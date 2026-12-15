import type { Guard } from "../client/guard";
import type { Key, KeyBuilder } from "../keys/keys";
import type { LocalWindow } from "./local-window";
import { HIT_SCRIPT } from "./scripts";
import type { RateLimitOptions, RateLimitVerdict, RateLimiter } from "./types";

export interface RateLimiterDeps {
  guard: Guard;
  keys: KeyBuilder;
  fallback: LocalWindow;
}

/**
 * The shared budget.
 *
 * This is the module the whole package was justified by: with rate-limit state
 * in one process, N replicas enforce N budgets.
 *
 * Failure policy is neither fail-open nor fail-closed but **degrade**: an
 * outage drops enforcement back to per-replica counters (today's behaviour)
 * and marks the verdict, rather than letting everything through — fail-open
 * re-opens the risk during exactly the incident an attacker would pick — or
 * refusing everyone, which turns a cache outage into a total one.
 */
export function createRateLimiter(deps: RateLimiterDeps): RateLimiter {
  const { guard, keys, fallback } = deps;

  return {
    hit(key, options) {
      return guard.execute<RateLimitVerdict>({
        operation: "hit",
        namespace: keys.namespaceOf(key),
        run: async (client) => {
          const raw = await client.eval(
            HIT_SCRIPT,
            [key, blockKeyFor(key)],
            [options.windowMs, options.limit, options.blockMs ?? 0],
          );
          return toVerdict(raw, options);
        },
        fallback: () => fallback.hit(key, options),
        outcome: (verdict) => (verdict.degraded ? "degraded" : "ok"),
      });
    },

    async reset(key) {
      fallback.reset(key);
      await guard.execute<number>({
        operation: "del",
        namespace: keys.namespaceOf(key),
        run: (client) => client.unlink([key, blockKeyFor(key)]),
        fallback: () => 0,
      });
    },
  };
}

/**
 * The block marker sits next to its counter so both hash to one Cluster slot —
 * see the note in `scripts.ts`.
 */
function blockKeyFor(key: Key): string {
  return `${key}:b`;
}

function toVerdict(raw: unknown, options: RateLimitOptions): RateLimitVerdict {
  if (!Array.isArray(raw)) {
    throw new TypeError("Rate limit script returned an unexpected shape");
  }

  const values = raw.map(toNumber);
  const hits = values[0] ?? 0;
  const ttl = values[1] ?? options.windowMs;
  const blocked = values[2] ?? 0;
  const blockRemaining = values[3] ?? ttl;

  return {
    allowed: blocked === 0,
    count: hits,
    remaining: Math.max(0, options.limit - hits),
    resetAfterMs: blocked === 1 ? blockRemaining : ttl,
    blocked: blocked === 1,
    degraded: false,
  };
}

/** Redis integers arrive as numbers; a fake or a proxy may hand back strings. */
function toNumber(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}
