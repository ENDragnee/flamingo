import type { AuditEvent, AuditSink } from "./types";

/** Why an event never reached its sink. Both are conditions to alert on. */
export type AuditDropReason = "delivery-failed" | "buffer-full";

export interface BufferedAuditSinkOptions {
  sink: AuditSink;
  /** Events per write. */
  batchSize: number;
  /** Most time an event waits before the timer writes it. */
  flushIntervalMs: number;
  /**
   * The most unwritten events held. Past it the incoming event is dropped,
   * so a sink outage becomes a counted loss instead of running out of memory.
   */
  maxBufferedEvents: number;
  onError?: (error: unknown, events: readonly AuditEvent[]) => void;
  /** Every event that will never be written. Wire it to a log line or a counter. */
  onDropped?: (events: readonly AuditEvent[], reason: AuditDropReason) => void;
}

/**
 * Holds `buffered` events and writes them in batches, off the request path.
 * A failed batch is retried event by event, and only events that still fail
 * are dropped. Flushes run one after another, so a flush called during
 * another one (as at shutdown) still writes what arrived meanwhile.
 *
 * On a serverless host the process may freeze once the response is sent:
 * call `flush()` after each request (Next's `after()`), not only on a timer.
 */
export class BufferedAuditSink {
  private buffer: AuditEvent[] = [];
  private timer?: ReturnType<typeof setInterval>;
  private inFlight?: Promise<void>;

  constructor(private readonly options: BufferedAuditSinkOptions) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.flush(), this.options.flushIntervalMs);
    (this.timer as { unref?: () => void }).unref?.();
  }

  record(event: AuditEvent): void {
    // Drop the incoming event, not the oldest held one: an audit trail with a
    // counted gap is better than one that silently rewrites its own tail.
    if (this.buffer.length >= this.options.maxBufferedEvents) {
      this.options.onDropped?.([event], "buffer-full");
      return;
    }
    this.buffer.push(event);
    if (this.buffer.length >= this.options.batchSize) void this.flush();
  }

  get pendingCount(): number {
    return this.buffer.length;
  }

  /** Writes everything held, after any flush already running. */
  flush(): Promise<void> {
    const next = (this.inFlight ?? Promise.resolve()).then(() => this.drain());
    this.inFlight = next.catch(() => undefined);
    return next;
  }

  async shutdown(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    await this.flush();
  }

  private async drain(): Promise<void> {
    while (this.buffer.length > 0) {
      const events = this.buffer.splice(0, this.options.batchSize);
      try {
        if (this.options.sink.recordMany) await this.options.sink.recordMany(events);
        else for (const event of events) await this.options.sink.record(event);
      } catch (error) {
        await this.retryEach(events, error);
      }
    }
  }

  private async retryEach(events: readonly AuditEvent[], batchError: unknown): Promise<void> {
    this.options.onError?.(batchError, events);
    for (const event of events) {
      try {
        await this.options.sink.record(event);
      } catch (error) {
        this.options.onError?.(error, [event]);
        this.options.onDropped?.([event], "delivery-failed");
      }
    }
  }
}
