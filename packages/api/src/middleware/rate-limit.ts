import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import type { ApiDeps } from "../deps";
import { ApiProblem } from "../errors";

/**
 * The caller's address: the first `X-Forwarded-For` hop, else `X-Real-IP`.
 * The host's proxy sets them; a request with neither shares one budget.
 */
export function clientAddress(c: Context): string {
  const forwarded = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || c.req.header("x-real-ip")?.trim() || "unknown";
}

/**
 * Refuses a caller over the app's budget for `bucket` with 429
 * `rate_limited` and `Retry-After`, before anything else runs, so the body
 * is never read (EPIC-08/D5). `message` is what the caller is told.
 */
export function rateLimited(
  deps: ApiDeps,
  bucket: string,
  message = "Too many requests. Try again in a moment",
) {
  return createMiddleware(async (c, next) => {
    if (!deps.rateLimit) throw new ApiProblem("unavailable", "Rate limits are not configured");
    const verdict = await deps.rateLimit(bucket, clientAddress(c));
    if (!verdict.allowed) {
      c.header("retry-after", String(Math.max(1, Math.ceil(verdict.resetAfterMs / 1000))));
      throw new ApiProblem("rate_limited", message);
    }
    await next();
  });
}
