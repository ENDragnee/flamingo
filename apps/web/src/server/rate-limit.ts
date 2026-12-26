import type { RateLimitVerdict } from "@waldo/api";
import { createDisabledRedis, createRedis, type RateLimitOptions, type Redis } from "@waldo/redis";
import { env } from "@/env";

/**
 * Flamingo's budgets for the public routes (ARCH-006 §4), per IP address.
 * A guest's repeat tap on "Call waiter" gets the same answer anyway, so the
 * limit only stops a script.
 */
const BUDGETS: Record<string, RateLimitOptions> = {
  "guest-call": { windowMs: 60_000, limit: 10 },
};

let redis: Redis | undefined;

/**
 * Shared through Redis when `REDIS_URL` is set; otherwise, and while Redis
 * is down, an in-process window (one instance). Connected on first use.
 */
function client(): Redis {
  const config = { keyPrefix: env.REDIS_KEY_PREFIX, environment: env.NODE_ENV };
  return (redis ??= env.REDIS_URL
    ? createRedis({ ...config, url: env.REDIS_URL })
    : createDisabledRedis(config));
}

/** `ApiDeps.rateLimit`: counts one request of `subject` against `bucket`'s budget. */
export async function rateLimit(bucket: string, subject: string): Promise<RateLimitVerdict> {
  const budget = BUDGETS[bucket];
  if (!budget) throw new Error(`No rate limit budget named "${bucket}"`);
  const redis = client();
  // Key segments allow letters, digits and `_.:@+=-`; anything else in an address becomes `_`.
  const key = redis.keys.key(
    "ratelimit",
    "public",
    bucket,
    subject.replace(/[^A-Za-z0-9_.:@+=-]/g, "_"),
  );
  const { allowed, resetAfterMs } = await redis.rateLimit.hit(key, budget);
  return { allowed, resetAfterMs };
}
