import {
  ACQUIRE_SCRIPT as LEASE_ACQUIRE_SCRIPT,
  READ_SCRIPT as LEASE_READ_SCRIPT,
  RELEASE_SCRIPT as LEASE_RELEASE_SCRIPT,
  RENEW_SCRIPT as LEASE_RENEW_SCRIPT,
} from "../lease/scripts";
import {
  CLAIM_SCRIPT as IDEMPOTENCY_CLAIM_SCRIPT,
  COMPLETE_SCRIPT as IDEMPOTENCY_COMPLETE_SCRIPT,
  RELEASE_SCRIPT as IDEMPOTENCY_RELEASE_SCRIPT,
} from "../idempotency/scripts";
import { EXTEND_SCRIPT, RELEASE_SCRIPT } from "../lock/scripts";
import { HIT_SCRIPT } from "../ratelimit/scripts";
import type { CommandClient, SubscriberClient } from "../client/types";

/**
 * An in-memory `CommandClient` for this package's unit tests.
 *
 * Not exported from the package: consumers mock the *contracts* (`Cache`,
 * `RateLimiter`) with object literals, which is the whole point of them being
 * interfaces. This exists so the package's own logic — TTL arithmetic, codec
 * versioning, single-flight, the breaker — can be tested without a server.
 *
 * It recognises this package's Lua scripts by identity and reimplements their
 * semantics in TypeScript. That is deliberately *not* proof of atomicity:
 * whether the real script is atomic under concurrency is only answerable
 * against a real server, which is what the `REDIS_TEST_URL` integration specs
 * are for.
 */

interface Entry {
  value: string;
  expiresAt: number;
}

export interface InMemoryClient extends CommandClient {
  /** Test hooks. */
  readonly store: Map<string, Entry>;
  readonly sets: Map<string, Set<string>>;
  readonly sortedSets: Map<string, Map<string, number>>;
  readonly published: { channel: string; message: string }[];
  infoBody: string;
  closed: boolean;
}

export function createInMemoryClient(now: () => number = Date.now): InMemoryClient {
  const store = new Map<string, Entry>();
  const sets = new Map<string, Set<string>>();
  const sortedSets = new Map<string, Map<string, number>>();
  const published: { channel: string; message: string }[] = [];

  function live(key: string): Entry | undefined {
    const entry = store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= now()) {
      store.delete(key);
      return undefined;
    }
    return entry;
  }

  function pttl(key: string): number {
    const entry = live(key);
    return entry ? entry.expiresAt - now() : -2;
  }

  const client: InMemoryClient = {
    store,
    sets,
    sortedSets,
    published,
    infoBody: "",
    closed: false,

    async get(key) {
      return live(key)?.value ?? null;
    },

    async setWithTtl(key, value, ttlMs, ifAbsent) {
      if (ifAbsent && live(key)) return false;
      store.set(key, { value, expiresAt: now() + ttlMs });
      return true;
    },

    async unlink(keys) {
      let removed = 0;
      for (const key of keys) {
        if (store.delete(key)) removed += 1;
        if (sets.delete(key)) removed += 1;
        if (sortedSets.delete(key)) removed += 1;
      }
      return removed;
    },

    async sadd(key, members) {
      const set = sets.get(key) ?? new Set<string>();
      const before = set.size;
      for (const member of members) set.add(member);
      sets.set(key, set);
      return set.size - before;
    },

    async smembers(key) {
      return [...(sets.get(key) ?? [])];
    },

    async pexpire(key, ttlMs) {
      const entry = live(key);
      if (entry) {
        entry.expiresAt = now() + ttlMs;
        return 1;
      }
      return sets.has(key) || sortedSets.has(key) ? 1 : 0;
    },

    async eval(script, keys, args) {
      if (script === HIT_SCRIPT) return hit(keys, args);
      if (script === RELEASE_SCRIPT) return release(keys, args);
      if (script === EXTEND_SCRIPT) return extend(keys, args);
      if (script === LEASE_ACQUIRE_SCRIPT) return leaseAcquire(keys, args);
      if (script === LEASE_RENEW_SCRIPT) return leaseRenew(keys, args);
      if (script === LEASE_RELEASE_SCRIPT) return leaseRelease(keys, args);
      if (script === LEASE_READ_SCRIPT) return leaseRead(keys);
      if (script === IDEMPOTENCY_CLAIM_SCRIPT) return idempotencyClaim(keys, args);
      if (script === IDEMPOTENCY_COMPLETE_SCRIPT) return idempotencyComplete(keys, args);
      if (script === IDEMPOTENCY_RELEASE_SCRIPT) return idempotencyRelease(keys);
      throw new Error("in-memory client does not implement this script");
    },

    async publish(channel, message) {
      published.push({ channel, message });
      return 1;
    },

    async ping() {
      return "PONG";
    },

    async info() {
      return client.infoBody;
    },

    async close() {
      client.closed = true;
    },
  };

  function hit(keys: readonly string[], args: readonly (string | number)[]): number[] {
    const counterKey = keys[0] ?? "";
    const blockKey = keys[1] ?? "";
    const windowMs = Number(args[0] ?? 0);
    const limit = Number(args[1] ?? 0);
    const blockMs = Number(args[2] ?? 0);

    const blockTtl = pttl(blockKey);
    if (blockTtl > 0) return [0, blockTtl, 1, blockTtl];

    const current = live(counterKey);
    const hits = Number(current?.value ?? 0) + 1;
    const expiresAt = current ? current.expiresAt : now() + windowMs;
    store.set(counterKey, { value: String(hits), expiresAt });
    const ttl = expiresAt - now();

    if (hits <= limit) return [hits, ttl, 0, 0];

    if (blockMs > 0) {
      store.set(blockKey, { value: "1", expiresAt: now() + blockMs });
      return [hits, ttl, 1, blockMs];
    }
    return [hits, ttl, 1, ttl];
  }

  function release(keys: readonly string[], args: readonly (string | number)[]): number {
    const key = keys[0] ?? "";
    if (live(key)?.value !== String(args[0])) return 0;
    store.delete(key);
    return 1;
  }

  function extend(keys: readonly string[], args: readonly (string | number)[]): number {
    const key = keys[0] ?? "";
    const entry = live(key);
    if (entry?.value !== String(args[0])) return 0;
    entry.expiresAt = now() + Number(args[1] ?? 0);
    return 1;
  }

  /**
   * The idempotency scripts, reimplemented. Semantics only, as above.
   */
  interface HeldClaim {
    f: string;
    c: number;
    e: number;
    a?: unknown;
  }

  function idempotencyClaim(
    keys: readonly string[],
    args: readonly (string | number)[],
  ): [string] | [string, string] {
    const key = keys[0] as string;
    const current = live(key);
    if (current) {
      const held = JSON.parse(current.value) as HeldClaim;
      const free = held.e <= Number(args[1]) || (held.a === undefined && held.c < Number(args[2]));
      if (!free) {
        if (held.f !== String(args[3])) return ["mismatch"];
        if (held.a === undefined) return ["in_progress"];
        return ["replay", current.value];
      }
    }
    store.set(key, { value: String(args[0]), expiresAt: now() + Number(args[4]) });
    return ["claimed"];
  }

  function idempotencyComplete(
    keys: readonly string[],
    args: readonly (string | number)[],
  ): number {
    const current = live(keys[0] as string);
    if (!current) return 0;
    const held = JSON.parse(current.value) as HeldClaim;
    if (held.a !== undefined) return 0;
    current.value = JSON.stringify({ ...held, a: JSON.parse(String(args[0])) as unknown });
    return 1;
  }

  function idempotencyRelease(keys: readonly string[]): number {
    const key = keys[0] as string;
    const current = live(key);
    if (!current) return 0;
    if ((JSON.parse(current.value) as HeldClaim).a !== undefined) return 0;
    store.delete(key);
    return 1;
  }

  /**
   * The lease scripts, reimplemented.
   *
   * The same caveat as the lock scripts above: this proves the *semantics*,
   * never the atomicity — whether the real script is atomic under concurrency
   * is only answerable against a real server.
   */
  function leaseAcquire(
    keys: readonly string[],
    args: readonly (string | number)[],
  ): [number, string, number] {
    const key = keys[0] as string;
    let value = String(args[0]);
    const userId = String(args[1]);
    const ttlMs = Number(args[2]);

    const current = live(key);
    if (current) {
      const holder = JSON.parse(current.value) as { u?: string; a?: number };
      // The same holder extends rather than contends: a client that
      // reconnected and asked again must not be told it is fighting itself.
      if (holder.u !== userId) {
        return [0, current.value, pttl(key)];
      }
      // And it keeps the moment the claim was first taken, so "held for" does
      // not restart on the reconnect that re-declared it.
      if (typeof holder.a === "number") {
        value = JSON.stringify({
          ...(JSON.parse(value) as Record<string, unknown>),
          a: holder.a,
        });
      }
    }

    store.set(key, { value, expiresAt: now() + ttlMs });
    return [1, value, pttl(key)];
  }

  function leaseRenew(keys: readonly string[], args: readonly (string | number)[]): number {
    const key = keys[0] as string;
    const entry = live(key);
    if (!entry) return 0;

    const holder = JSON.parse(entry.value) as { t?: string };
    // The **token**, not the holder: a second tab belonging to the same person
    // does not hold this claim.
    if (holder.t !== String(args[0])) return 0;

    entry.expiresAt = now() + Number(args[1]);
    return 1;
  }

  function leaseRelease(keys: readonly string[], args: readonly (string | number)[]): number {
    const key = keys[0] as string;
    const entry = live(key);
    if (!entry) return 0;

    const holder = JSON.parse(entry.value) as { t?: string };
    if (holder.t !== String(args[0])) return 0;

    store.delete(key);
    return 1;
  }

  function leaseRead(keys: readonly string[]): [string, number] | null {
    const key = keys[0] as string;
    const entry = live(key);
    return entry ? [entry.value, pttl(key)] : null;
  }

  return client;
}

/** The subscriber half: delivers whatever a test hands to `emit`. */
export interface InMemorySubscriber extends SubscriberClient {
  emit(channel: string, message: string): void;
  reconnect(): void;
  readonly channels: Set<string>;
}

export function createInMemorySubscriber(): InMemorySubscriber {
  const channels = new Set<string>();
  const messageListeners = new Set<(channel: string, message: string) => void>();
  const reconnectListeners = new Set<() => void>();

  return {
    channels,

    async subscribe(names) {
      for (const name of names) channels.add(name);
    },

    async unsubscribe(names) {
      for (const name of names) channels.delete(name);
    },

    onMessage(listener) {
      messageListeners.add(listener);
    },

    onReconnect(listener) {
      reconnectListeners.add(listener);
    },

    async close() {
      channels.clear();
      messageListeners.clear();
      reconnectListeners.clear();
    },

    emit(channel, message) {
      for (const listener of messageListeners) listener(channel, message);
    },

    reconnect() {
      for (const listener of reconnectListeners) listener();
    },
  };
}
