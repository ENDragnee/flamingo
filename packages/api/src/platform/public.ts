import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { dataEnvelope, errorBodySchema, guestCallResultSchema } from "@waldo/contracts";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import type { ApiDeps } from "../deps";
import { ApiProblem, errorResponses, validationHook } from "../errors";
import { idempotencyHeaders, idempotent } from "../middleware/idempotency";

const problem = (description: string) => ({
  description,
  content: { "application/json": { schema: errorBodySchema } },
});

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
 * `rate_limited` and `Retry-After`, before anything else runs.
 */
export function rateLimited(deps: ApiDeps, bucket: string) {
  return createMiddleware(async (c, next) => {
    if (!deps.rateLimit) throw new ApiProblem("unavailable", "Rate limits are not configured");
    const verdict = await deps.rateLimit(bucket, clientAddress(c));
    if (!verdict.allowed) {
      c.header("retry-after", String(Math.max(1, Math.ceil(verdict.resetAfterMs / 1000))));
      throw new ApiProblem("rate_limited", "Too many requests. Try again in a moment");
    }
    await next();
  });
}

/**
 * `/api/public/*` (ARCH-004 §3): for guests, with no sign-in. Each route is
 * limited per IP address. They are outside `/api/v1` and its OpenAPI
 * document; `add-public-site` builds the pages that call them.
 */
export function publicRoutes(deps: ApiDeps) {
  const calls = () => {
    if (!deps.modules?.calls) throw new ApiProblem("unavailable", "Guest calls are not configured");
    return deps.modules.calls;
  };

  const callWaiter = createRoute({
    method: "post",
    path: "/tables/{qrCode}/call",
    operationId: "callWaiter",
    tags: ["public"],
    summary: "A guest calls a waiter to the table whose QR code they scanned",
    middleware: [
      rateLimited(deps, "guest-call"),
      idempotent(deps, { caller: (c) => `ip:${clientAddress(c)}` }),
    ] as const,
    request: {
      params: z.object({ qrCode: z.string().min(1).max(64) }),
      headers: idempotencyHeaders,
    },
    responses: {
      200: {
        description:
          "A waiter is on the way, whether this call is new or the table was already calling",
        content: { "application/json": { schema: dataEnvelope(guestCallResultSchema) } },
      },
      404: problem("No such table"),
      429: problem("Too many calls from this address"),
      ...errorResponses,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook }).openapi(callWaiter, async (c) => {
    const { qrCode } = c.req.valid("param");
    const result = await calls().guestCall(qrCode, c.req.raw.headers);
    if (!result.ok) throw new ApiProblem(result.error.code, result.error.message);
    return c.json({ data: result.value }, 200);
  });
}
