import type { RateLimitVerdict } from "@waldo/api";
import type { RateLimitOptions } from "@waldo/redis";
import { keySegment, redis } from "./redis";

/**
 * Flamingo's budgets for the public routes (ARCH-006 §4), per IP address.
 * A guest's repeat tap on "Call waiter" gets the same answer anyway, so the
 * limit only stops a script. The request forms' budgets (EPIC-08/D5) are
 * far above one family's use; the per-phone limit is Postgres's.
 */
export const BUDGETS: Record<string, RateLimitOptions> = {
  "guest-call": { windowMs: 60_000, limit: 10 },
  /** `GET /api/public/requests/token`: 60 an hour. */
  "request-token": { windowMs: 60 * 60_000, limit: 60 },
  /** `POST /api/public/requests/room` and `/lounge`, together: 10 an hour. */
  "request-form": { windowMs: 60 * 60_000, limit: 10 },
};

/**
 * `ApiDeps.rateLimit`: counts one request of `subject` against `bucket`'s
 * budget. Shared through Redis when `REDIS_ENABLED` is true; otherwise, and
 * while Redis is down, an in-process window (one instance).
 */
export async function rateLimit(bucket: string, subject: string): Promise<RateLimitVerdict> {
  const budget = BUDGETS[bucket];
  if (!budget) throw new Error(`No rate limit budget named "${bucket}"`);
  const client = redis();
  const key = client.keys.key("ratelimit", "public", bucket, keySegment(subject));
  const { allowed, resetAfterMs } = await client.rateLimit.hit(key, budget);
  return { allowed, resetAfterMs };
}
