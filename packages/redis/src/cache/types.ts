import type { Codec } from "../codec/codec";
import type { Key } from "../keys/keys";

export interface CacheWriteOptions<T> {
  /**
   * Required, not optional-with-a-default: every key in this keyspace has a
   * TTL, and the type system is a better place to enforce that than review.
   */
  ttlMs: number;
  /**
   * Tags this entry belongs to, for `delByTag`. Costs two extra commands per
   * write, so tag only what you will actually invalidate as a group.
   */
  tags?: readonly string[];
  codec?: Codec<T>;
}

export interface Cache {
  /** `undefined` for a miss, a decode failure, and a Redis outage alike. */
  get<T>(key: Key, codec?: Codec<T>): Promise<T | undefined>;
  set<T>(key: Key, value: T, options: CacheWriteOptions<T>): Promise<void>;
  /**
   * Read-through with in-process single-flight: N concurrent misses on one key
   * run `load` once. Deliberately not a distributed lock — a cache fill that
   * needs cross-replica coordination is a thundering-herd problem worth
   * solving explicitly, not by default.
   */
  getOrSet<T>(key: Key, options: CacheWriteOptions<T>, load: () => Promise<T>): Promise<T>;
  del(...keys: readonly Key[]): Promise<void>;
  /** Invalidates every entry written with `tag`. Never uses `KEYS`. */
  delByTag(tag: string): Promise<void>;
}
