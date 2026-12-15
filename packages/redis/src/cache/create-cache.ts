import type { Guard } from "../client/guard";
import { codecFor, type Codec } from "../codec/codec";
import type { Key, KeyBuilder } from "../keys/keys";
import type { Cache, CacheWriteOptions } from "./types";

export interface CacheDeps {
  guard: Guard;
  keys: KeyBuilder;
}

/**
 * The read-through cache.
 *
 * Fails open throughout: a miss, a decode failure and a dead server are the
 * same answer to the caller, because a cache outage should cost latency and
 * not availability. Authorization fails closed for the opposite reason: a
 * missing authorization answer must never become a grant, while a missing
 * cached answer is merely slow.
 */
export function createCache(deps: CacheDeps): Cache {
  const { guard, keys } = deps;
  /** In-flight loads, so N concurrent misses hit the origin once. */
  const inFlight = new Map<string, Promise<unknown>>();

  async function get<T>(key: Key, codec?: Codec<T>): Promise<T | undefined> {
    const decode = codecFor(codec);

    const raw = await guard.execute<string | null>({
      operation: "get",
      namespace: keys.namespaceOf(key),
      run: (client) => client.get(key),
      fallback: () => null,
      outcome: (value) => (value === null ? "miss" : "ok"),
    });

    return raw === null ? undefined : decode.decode(raw);
  }

  async function set<T>(key: Key, value: T, options: CacheWriteOptions<T>): Promise<void> {
    const namespace = keys.namespaceOf(key);
    const encoded = codecFor(options.codec).encode(value);

    await guard.execute<boolean>({
      operation: "set",
      namespace,
      run: (client) => client.setWithTtl(key, encoded, options.ttlMs),
      fallback: () => false,
    });

    if (!options.tags?.length) return;

    // Separate commands rather than one script with the `SET`: the entry and
    // its tag set are different keys, and a Lua script spanning two hash slots
    // is a `CROSSSLOT` error the day this moves to Cluster. Two extra round
    // trips, and only for tagged entries.
    for (const tag of options.tags) {
      const tagSet = keys.tagSet(tag);
      await guard.execute<boolean>({
        operation: "tag",
        namespace,
        run: async (client) => {
          await client.sadd(tagSet, [key]);
          // Refreshed on every write, so the set outlives its newest member.
          // It may still list keys that have already expired; `delByTag`
          // unlinks those harmlessly.
          await client.pexpire(tagSet, options.ttlMs);
          return true;
        },
        fallback: () => false,
      });
    }
  }

  async function getOrSet<T>(
    key: Key,
    options: CacheWriteOptions<T>,
    load: () => Promise<T>,
  ): Promise<T> {
    const cached = await get(key, options.codec);
    if (cached !== undefined) return cached;

    const pending = inFlight.get(key);
    if (pending) return (await pending) as T;

    const promise = (async () => {
      try {
        const value = await load();
        // A failed write is not a failed read: the caller gets its value and
        // the next request tries the cache again.
        await set(key, value, options);
        return value;
      } finally {
        inFlight.delete(key);
      }
    })();

    inFlight.set(key, promise);
    return promise;
  }

  async function del(...target: readonly Key[]): Promise<void> {
    const first = target[0];
    if (!first) return;

    await guard.execute<number>({
      operation: "del",
      namespace: keys.namespaceOf(first),
      run: (client) => client.unlink(target),
      fallback: () => 0,
    });
  }

  async function delByTag(tag: string): Promise<void> {
    const tagSet = keys.tagSet(tag);

    const members = await guard.execute<string[]>({
      operation: "tag",
      namespace: "cache",
      run: (client) => client.smembers(tagSet),
      fallback: () => [],
    });

    if (members.length === 0) return;

    await guard.execute<number>({
      operation: "del",
      namespace: "cache",
      run: (client) => client.unlink([...members, tagSet]),
      fallback: () => 0,
    });
  }

  return { get, set, getOrSet, del, delByTag };
}
