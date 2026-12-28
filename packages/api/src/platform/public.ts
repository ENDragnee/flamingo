import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { dataEnvelope, errorBodySchema, guestCallResultSchema } from "@waldo/contracts";
import type { ApiDeps } from "../deps";
import { ApiProblem, errorResponses, validationHook } from "../errors";
import { idempotencyHeaders, idempotent } from "../middleware/idempotency";
import { clientAddress, rateLimited } from "../middleware/rate-limit";

const problem = (description: string) => ({
  description,
  content: { "application/json": { schema: errorBodySchema } },
});

/**
 * `/api/public/*` (ARCH-004 §3): for guests, with no sign-in. Each route is
 * limited per IP address. They are outside `/api/v1` and its OpenAPI
 * document. The requests module mounts its own guest routes beside these
 * (`modules/requests/public.ts`, EPIC-08/D1).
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
        content: {
          "application/json": { schema: dataEnvelope(guestCallResultSchema) },
        },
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
