import {
  BufferedAuditSink,
  type AuditDropReason,
  type BufferedAuditSinkOptions,
} from "./buffered-sink";
import { createRedactor, normalizeAuditEvent } from "./redaction";
import type { AuditEvent, AuditEventInput, AuditSink, TransactionalAuditSink } from "./types";

export interface AuditBufferOptions {
  batchSize: number;
  flushIntervalMs: number;
  maxBufferedEvents: number;
}

export interface AuditServiceOptions<Tx, Action extends string, Entity extends string> {
  /** Writes an entry in the caller's transaction (`inTransaction`). */
  transactionalSink: TransactionalAuditSink<Tx, Action, Entity>;
  /** Writes immediate entries, and buffered ones in batches. */
  sink: AuditSink<Action, Entity>;
  buffer: AuditBufferOptions;
  /** The app's own keys to redact, on top of passwords, secrets and tokens. */
  redactKeys?: readonly string[];
  onDeliveryError?: (error: unknown, events: readonly AuditEvent<Action, Entity>[]) => void;
  onDropped?: (events: readonly AuditEvent<Action, Entity>[], reason: AuditDropReason) => void;
  /** A `recordBestEffort` call that failed; the entry is lost. */
  onBestEffortError?: (error: unknown, input: AuditEventInput<Action, Entity>) => void;
}

export interface AuditService<Tx, Action extends string = string, Entity extends string = string> {
  /**
   * Writes the entry in the caller's transaction, so the change and its entry
   * are saved together or not at all. Use it for every change of state.
   */
  inTransaction(tx: Tx, input: AuditEventInput<Action, Entity>): Promise<void>;
  /**
   * Writes an entry that has no transaction to join: at once, or batched off
   * the request path when `delivery` is `buffered`.
   */
  record(input: AuditEventInput<Action, Entity>): Promise<void>;
  /** As `record`, but a failure is reported to `onBestEffortError` instead of thrown. */
  recordBestEffort(input: AuditEventInput<Action, Entity>): Promise<void>;
  /** Writes every buffered entry now. Call it after each request on serverless hosts. */
  flush(): Promise<void>;
  pendingCount(): number;
  /** Stops the timer and writes what is left. */
  shutdown(): Promise<void>;
}

/** The framework-free audit writer. The app supplies the sinks; every rule about an entry is here. */
export function createAuditService<
  Tx,
  Action extends string = string,
  Entity extends string = string,
>(options: AuditServiceOptions<Tx, Action, Entity>): AuditService<Tx, Action, Entity> {
  const redact = createRedactor(options.redactKeys);
  const buffered = new BufferedAuditSink({
    sink: options.sink as AuditSink,
    ...options.buffer,
    onError: options.onDeliveryError as BufferedAuditSinkOptions["onError"],
    onDropped: options.onDropped as BufferedAuditSinkOptions["onDropped"],
  });
  buffered.start();

  async function record(input: AuditEventInput<Action, Entity>): Promise<void> {
    if (input.delivery === "transactional") {
      throw new Error(
        "A transactional audit entry needs its transaction: call inTransaction(tx, input)",
      );
    }
    const event = normalizeAuditEvent(input, redact, input.delivery ?? "immediate");
    if (event.delivery === "buffered") buffered.record(event as AuditEvent);
    else await options.sink.record(event);
  }

  return {
    async inTransaction(tx, input) {
      await options.transactionalSink.record(
        tx,
        normalizeAuditEvent(input, redact, "transactional"),
      );
    },
    record,
    async recordBestEffort(input) {
      try {
        await record(input);
      } catch (error) {
        options.onBestEffortError?.(error, input);
      }
    },
    flush: () => buffered.flush(),
    pendingCount: () => buffered.pendingCount,
    shutdown: () => buffered.shutdown(),
  };
}
