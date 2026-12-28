import type { Cache } from "../cache/types";
import type { IdempotencyKeys } from "../idempotency/types";
import type { KeyBuilder } from "../keys/keys";
import type { LeaseManager } from "../lease/types";
import type { LockManager } from "../lock/types";
import type { Publisher, Subscriber } from "../pubsub/types";
import type { RateLimiter } from "../ratelimit/types";
import type { RedisTelemetry } from "../telemetry/types";

/**
 * The narrow slice of the driver this package uses.
 *
 * Semantic method names rather than the driver's own (`setWithTtl`, not
 * `set(key, value, "PX", ms, "NX")`) for two reasons: a test fake is a dozen
 * lines instead of a mock of a 200-method class, and the driver decision stays
 * reversible — `client/connection.ts` is the only file that adapts one to the
 * other.
 */
export interface CommandClient {
  get(key: string): Promise<string | null>;
  /** `false` when `ifAbsent` was requested and the key already existed. */
  setWithTtl(key: string, value: string, ttlMs: number, ifAbsent?: boolean): Promise<boolean>;
  /** `UNLINK`, not `DEL`: large values are freed off the main thread. */
  unlink(keys: readonly string[]): Promise<number>;
  sadd(key: string, members: readonly string[]): Promise<number>;
  smembers(key: string): Promise<string[]>;
  pexpire(key: string, ttlMs: number): Promise<number>;
  eval(
    script: string,
    keys: readonly string[],
    args: readonly (string | number)[],
  ): Promise<unknown>;
  publish(channel: string, message: string): Promise<number>;
  ping(): Promise<string>;
  info(section?: string): Promise<string>;
  close(): Promise<void>;
}

/**
 * A connection in subscribe mode. Separate from `CommandClient` because it is
 * a separate connection: Redis forbids ordinary commands on a subscribed
 * connection, so sharing one is how a client silently stops answering `GET`
 * after somebody adds a subscription.
 */
export interface SubscriberClient {
  subscribe(channels: readonly string[]): Promise<void>;
  unsubscribe(channels: readonly string[]): Promise<void>;
  onMessage(listener: (channel: string, message: string) => void): void;
  /**
   * Fires after the connection comes back. A resubscribed consumer has missed
   * everything published while it was gone — pub/sub is at-most-once — so the
   * gap is surfaced rather than papered over.
   */
  onReconnect(listener: () => void): void;
  close(): Promise<void>;
}

export interface RedisTlsConfig {
  rejectUnauthorized?: boolean;
  ca?: string;
}

export interface RedisBreakerConfig {
  /** Consecutive failures before commands short-circuit. */
  failureThreshold?: number;
  /** How long they short-circuit for before one probe is let through. */
  cooldownMs?: number;
}

export interface RedisConfig {
  /** `redis://` or `rediss://`. No default — the app owns configuration. */
  url: string;
  /**
   * Product prefix for every key, e.g. the app's name. Required: two apps
   * sharing one Redis must never share a keyspace.
   */
  keyPrefix: string;
  /** Environment slice of the keyspace. Required; see `keys/keys.ts`. */
  environment: string;
  /**
   * Per-command ceiling, in ms. Low by design: fail-open is meaningless if the
   * failure takes 30 seconds to arrive, because the request has already spent
   * that time holding resources.
   */
  commandTimeoutMs?: number;
  connectTimeoutMs?: number;
  /** Retries per command. One, not five — a retry storm makes an outage. */
  maxRetriesPerRequest?: number;
  breaker?: RedisBreakerConfig;
  tls?: RedisTlsConfig;
}

export interface RedisDeps {
  /**
   * A pre-built command connection. The seam tests use, and the one that keeps
   * `createRedis` free of import-time I/O.
   */
  client?: CommandClient;
  /** Built on the first `subscriber()` call, not before. */
  subscriberFactory?: () => SubscriberClient;
  telemetry?: RedisTelemetry;
  now?: () => number;
  /** Lock fencing tokens. Injected so a test can make them predictable. */
  randomToken?: () => string;
}

export interface RedisHealth {
  status: "up" | "degraded" | "down";
  /** Round-trip time of the `PING` that produced this snapshot. */
  latencyMs: number;
  /**
   * Non-zero means the server is evicting under `maxmemory`, which on a
   * `noeviction`-by-design instance means a rate-limit counter or a lock has
   * silently disappeared. Alarming, not informational.
   */
  evictedKeys?: number;
  usedMemoryBytes?: number;
  connectedClients?: number;
  /**
   * The server's `maxmemory-policy`. Reported because this design assumes
   * `noeviction` — an LRU policy on a shared instance evicts rate-limit
   * counters and locks, and nothing else would ever tell you.
   */
  maxmemoryPolicy?: string;
  error?: string;
}

/** Everything a consumer gets from `createRedis`. */
export interface Redis {
  readonly keys: KeyBuilder;
  readonly cache: Cache;
  readonly rateLimit: RateLimiter;
  readonly publisher: Publisher;
  /** Allocates the subscriber-role connection on first call. */
  subscriber(): Subscriber;
  readonly lock: LockManager;
  /**
   * Advisory editing claims — *"Getu is editing this"*.
   *
   * A sibling of `lock`, not a widening of it: `LockManager` answers "may I
   * proceed?" and is correct without holder identity, while a lease must also
   * answer "who holds this, and until when?". And where a lock guards work, a
   * lease guards nothing — the row's `revision` is what stands between two
   * writers, which is what makes it safe for this to live in an optional
   * component.
   */
  readonly lease: LeaseManager;
  /**
   * Idempotency keys: the first answer to a request, replayed to its
   * repeats. Answers `unavailable` when Redis cannot, so the caller can fall
   * back to a durable store.
   */
  readonly idempotency: IdempotencyKeys;
  health(): Promise<RedisHealth>;
  /** Closes both connections. Safe to call more than once. */
  quit(): Promise<void>;
}
