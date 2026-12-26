import { createKeyBuilder } from "../keys/keys";
import { createLocalWindow } from "../ratelimit/local-window";
import type { Redis, RedisConfig } from "./types";

/**
 * A client for a deployment that has no Redis yet.
 *
 * Authorization denies when unconfigured, because a permissive authorization
 * system is worse than none. Here the safe direction is the other way: an
 * environment without Redis should behave exactly as this app behaved before
 * Redis existed — cache misses, per-replica rate limiting — rather than refuse
 * to serve. The one thing it must not do is pretend to be healthy.
 */
export function createDisabledRedis(config: Pick<RedisConfig, "keyPrefix" | "environment">): Redis {
  const keys = createKeyBuilder({
    prefix: config.keyPrefix,
    environment: config.environment,
  });
  const fallback = createLocalWindow();

  return {
    keys,

    cache: {
      get: async () => undefined,
      set: async () => {},
      // Straight to the origin, every time: exactly what the code did before
      // there was a cache to consult.
      getOrSet: (_key, _options, load) => load(),
      del: async () => {},
      delByTag: async () => {},
    },

    // The in-process counter, marked `degraded` — the same answer an outage
    // produces, so telemetry does not need a special case for "not configured".
    rateLimit: {
      hit: async (key, options) => fallback.hit(key, options),
      reset: async (key) => fallback.reset(key),
    },

    publisher: { publish: async () => {} },

    subscriber() {
      return {
        subscribe: async () => async () => {},
        onReconnect: () => {},
        close: async () => {},
      };
    },

    lock: { acquire: async () => null },
    // "Nobody is editing", which is the honest answer when there is nowhere to
    // record a claim — and, because the revision is what protects the write,
    // it degrades to a missing banner rather than to a lost update.
    lease: {
      acquire: async () => ({ acquired: false, holder: null }),
      renew: async () => false,
      release: async () => {},
      read: async () => null,
    },

    // Nowhere to keep a claim: the caller falls back to its durable store.
    idempotency: {
      claim: async () => ({ kind: "unavailable" }),
      complete: async () => false,
      release: async () => false,
    },

    health: async () => ({
      status: "down",
      latencyMs: 0,
      error: "Redis is disabled by configuration",
    }),

    quit: async () => {},
  };
}
