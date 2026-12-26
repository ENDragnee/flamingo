/**
 * `@waldo/redis`: reusable Redis features, as plain functions.
 *
 * Copied from maya-flix `@etm/redis` without its video stream leases.
 * Importing this package opens no connection and reads no environment
 * variable; the app passes `keyPrefix` and `environment`. Without Redis the
 * app uses `createDisabledRedis()`.
 */

export { createRedis } from "./client/create-redis";
export { createDisabledRedis } from "./client/disabled";
export { RedisKeyError, RedisUnavailableError, isTransientRedisError } from "./client/errors";
export type {
  CommandClient,
  Redis,
  RedisBreakerConfig,
  RedisConfig,
  RedisDeps,
  RedisHealth,
  RedisTlsConfig,
  SubscriberClient,
} from "./client/types";

export { createKeyBuilder, NAMESPACES } from "./keys/keys";
export type {
  Channel,
  HashTag,
  Key,
  KeyBuilder,
  KeyBuilderConfig,
  KeySegment,
  Namespace,
} from "./keys/keys";

export { codecFor, jsonCodec, rawCodec } from "./codec/codec";
export type { Codec, JsonCodecOptions } from "./codec/codec";

export type { Cache, CacheWriteOptions } from "./cache/types";
export type { RateLimiter, RateLimitOptions, RateLimitVerdict } from "./ratelimit/types";
export type { Publisher, Subscriber, Unsubscribe } from "./pubsub/types";
export type { Lock, LockManager, LockOptions } from "./lock/types";
export type { LeaseHolder, LeaseManager, LeaseResult, LeaseState } from "./lease/types";
export type { IdempotencyClaim, IdempotencyKeys, IdempotentAnswer } from "./idempotency/types";
export type { RedisEvent, RedisOperation, RedisOutcome, RedisTelemetry } from "./telemetry/types";
