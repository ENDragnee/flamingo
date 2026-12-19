import type { RedisEvent, RedisOperation, RedisOutcome, RedisTelemetry } from "../telemetry/types";
import { RedisUnavailableError } from "./errors";
import type { CommandClient } from "./types";

/**
 * Every command in this package goes through here.
 *
 * It is the file that makes ARCH-006 §4 (Redis is never the source of truth) true rather than
 * aspirational: one timeout, one circuit breaker, one telemetry event, and a
 * caller-declared fallback. Without the breaker, "Redis is down" costs every
 * request a full timeout and the API goes down with it; with it, the first few
 * requests pay the timeout and the rest short-circuit to the fallback.
 */

export interface GuardedCall<T> {
  operation: RedisOperation;
  namespace: string;
  run: (client: CommandClient) => Promise<T>;
  /**
   * What to answer when the command could not run. Required, and taking the
   * reason, so no call site can be written without deciding what an outage
   * means for it.
   */
  fallback: (reason: RedisOutcome, error: unknown) => T;
  /** Refines a successful outcome — a cache read reports `miss`, not `ok`. */
  outcome?: (value: T) => RedisOutcome;
}

export interface Guard {
  execute<T>(call: GuardedCall<T>): Promise<T>;
  /** Bypasses the fallback — for callers that must see the failure (health). */
  executeOrThrow<T>(call: Omit<GuardedCall<T>, "fallback">): Promise<T>;
  readonly breakerOpen: () => boolean;
}

export interface GuardConfig {
  commandTimeoutMs: number;
  failureThreshold: number;
  cooldownMs: number;
}

export interface GuardDeps {
  client: CommandClient;
  telemetry: RedisTelemetry;
  now: () => number;
}

export function createGuard(config: GuardConfig, deps: GuardDeps): Guard {
  const { client, telemetry, now } = deps;

  let consecutiveFailures = 0;
  let openUntil = 0;

  function record(event: RedisEvent): void {
    try {
      telemetry.record(event);
    } catch {
      // Telemetry must never be the reason a cache read fails.
    }
  }

  function onSuccess(): void {
    consecutiveFailures = 0;
    openUntil = 0;
  }

  function onFailure(): void {
    consecutiveFailures += 1;
    if (consecutiveFailures >= config.failureThreshold) {
      // Half-open by construction: once the cooldown elapses the next command
      // is let through as the probe. It either succeeds and closes the breaker
      // or fails and pushes `openUntil` out again.
      openUntil = now() + config.cooldownMs;
    }
  }

  async function attempt<T>(call: Omit<GuardedCall<T>, "fallback">): Promise<T> {
    const startedAt = now();

    if (openUntil > startedAt) {
      record({
        operation: call.operation,
        namespace: call.namespace,
        outcome: "short-circuited",
        durationMs: 0,
      });
      throw new RedisUnavailableError(
        `Redis circuit is open for another ${openUntil - startedAt}ms`,
        "short-circuited",
      );
    }

    try {
      const value = await withTimeout(call.run(client), config.commandTimeoutMs, call.operation);
      onSuccess();
      record({
        operation: call.operation,
        namespace: call.namespace,
        outcome: call.outcome?.(value) ?? "ok",
        durationMs: now() - startedAt,
      });
      return value;
    } catch (error) {
      onFailure();
      record({
        operation: call.operation,
        namespace: call.namespace,
        outcome: reasonOf(error),
        durationMs: now() - startedAt,
        error,
      });
      throw error;
    }
  }

  return {
    async execute(call) {
      try {
        return await attempt(call);
      } catch (error) {
        return call.fallback(reasonOf(error), error);
      }
    },

    executeOrThrow(call) {
      return attempt(call);
    },

    breakerOpen: () => openUntil > now(),
  };
}

function reasonOf(error: unknown): RedisOutcome {
  // `reason` is already the outcome vocabulary: timeout, short-circuited, or
  // a plain error the driver raised.
  return error instanceof RedisUnavailableError ? error.reason : "error";
}

/**
 * Races the command against the ceiling.
 *
 * The driver has its own `commandTimeout`, and this duplicates it on purpose:
 * that one covers a slow server, this one covers a driver that never settles
 * the promise at all — a reconnect loop with an offline queue, most often. The
 * command may still be in flight when this rejects; nothing here retries, so
 * an at-most-once effect stays at-most-once.
 */
async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  operation: string,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;

  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(
            new RedisUnavailableError(`Redis ${operation} exceeded ${timeoutMs}ms`, "timeout"),
          );
        }, timeoutMs);
        // Never the reason a process stays alive during a drain.
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
