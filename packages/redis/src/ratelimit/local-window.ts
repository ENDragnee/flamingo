import type { RateLimitOptions, RateLimitVerdict } from "./types";

export interface LocalWindow {
  hit(key: string, options: RateLimitOptions): RateLimitVerdict;
  reset(key: string): void;
  size(): number;
}

export interface LocalWindowConfig {
  /**
   * Bound on tracked subjects. The fallback runs during an outage, which is
   * exactly when an unbounded map would turn a cache incident into an
   * out-of-memory one.
   */
  maxEntries?: number;
}

interface Entry {
  count: number;
  expiresAt: number;
  blockedUntil: number;
}

/**
 * The in-process counter that answers when Redis cannot.
 *
 * This is what "degrade, never disable" means concretely: during an outage the
 * budget is enforced per replica — today's behaviour, and strictly better than
 * fail-open — and every verdict it produces is marked `degraded` so the
 * difference is visible in telemetry instead of silent.
 */
export function createLocalWindow(
  config: LocalWindowConfig = {},
  now: () => number = Date.now,
): LocalWindow {
  const maxEntries = config.maxEntries ?? 10_000;
  const entries = new Map<string, Entry>();

  function evictIfNeeded(): void {
    if (entries.size <= maxEntries) return;
    // Insertion-ordered, so the first key is the oldest window. One eviction
    // per insert keeps the bound without a sweep.
    const oldest = entries.keys().next();
    if (!oldest.done) entries.delete(oldest.value);
  }

  return {
    hit(key, options) {
      const at = now();
      const existing = entries.get(key);

      if (existing && existing.blockedUntil > at) {
        return {
          allowed: false,
          count: existing.count,
          remaining: 0,
          resetAfterMs: existing.blockedUntil - at,
          blocked: true,
          degraded: true,
        };
      }

      const entry =
        existing && existing.expiresAt > at
          ? existing
          : { count: 0, expiresAt: at + options.windowMs, blockedUntil: 0 };

      entry.count += 1;
      entries.set(key, entry);
      evictIfNeeded();

      const blocked = entry.count > options.limit;
      if (blocked && options.blockMs) entry.blockedUntil = at + options.blockMs;

      return {
        allowed: !blocked,
        count: entry.count,
        remaining: Math.max(0, options.limit - entry.count),
        resetAfterMs: blocked
          ? Math.max(entry.blockedUntil - at, entry.expiresAt - at)
          : entry.expiresAt - at,
        blocked,
        degraded: true,
      };
    },

    reset(key) {
      entries.delete(key);
    },

    size: () => entries.size,
  };
}
