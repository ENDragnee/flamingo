/**
 * What the package reports about itself, and nothing about how.
 *
 * The package emits structured events, and the app decides whether they
 * become a log line, a metric or a breadcrumb.
 */

export type RedisOperation =
  | "connect"
  | "get"
  | "set"
  | "del"
  | "tag"
  | "hit"
  | "publish"
  | "subscribe"
  | "acquire"
  | "release"
  | "ping";

/**
 * `degraded` is the load-bearing one: it means the command failed and a
 * declared fallback answered instead. A rate-limit check that returns
 * `degraded` is a security signal, not a performance one.
 */
export type RedisOutcome = "ok" | "miss" | "error" | "degraded" | "timeout" | "short-circuited";

export interface RedisEvent {
  operation: RedisOperation;
  /**
   * The key's namespace — never the key itself. Keys carry organization and
   * user ids, and telemetry is the one place they would leak into a log
   * aggregator that has a different retention policy than the database.
   */
  namespace: string;
  outcome: RedisOutcome;
  durationMs: number;
  error?: unknown;
}

export interface RedisTelemetry {
  record(event: RedisEvent): void;
}
