import type { AuthRateLimitStore } from "@waldo/auth/server";
import type { Redis } from "@waldo/redis";
import { keySegment } from "./redis";

/**
 * Better Auth's rate-limit counters (sign-in, password change and the
 * default budget) on the app's Redis client, under
 * `{prefix}:{env}:ratelimit:auth:{key}`, so every instance counts together.
 * Better Auth's key is the caller's address and the path.
 *
 * `consume` counts and checks in one step: `rateLimit.hit` is one Lua call
 * on Redis, whose counter expires with the window. With Redis off, or while
 * it is down, the client counts in this process, as Better Auth's own memory
 * store would.
 */
export function authRateLimitStore(client: () => Redis): AuthRateLimitStore {
  return {
    async consume(key, rule) {
      const redis = client();
      const verdict = await redis.rateLimit.hit(
        redis.keys.key("ratelimit", "auth", keySegment(key)),
        {
          windowMs: rule.window * 1000,
          limit: rule.max,
        },
      );
      return {
        allowed: verdict.allowed,
        retryAfter: verdict.allowed ? null : Math.max(1, Math.ceil(verdict.resetAfterMs / 1000)),
      };
    },
  };
}
