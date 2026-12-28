import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  formTokenSchema,
  publicLoungeRequestSchema,
  publicRoomRequestSchema,
  REQUEST_MESSAGES,
  requestReceivedSchema,
} from "@waldo/contracts";
import type { Result } from "@waldo/shared";
import type { Context } from "hono";
import type { ApiDeps, UseCaseError } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { body, json, problem, unwrapped } from "../../../http";
import { idempotencyHeaders, idempotent } from "../../../middleware/idempotency";
import { clientAddress, rateLimited } from "../../../middleware/rate-limit";
import { requestsOpen } from "../open";

/**
 * The guest's request forms (FEATURE-0802, EPIC-08/D5, D6), under
 * `/api/public`: `deps.modules?.requests?.forms` for the submits, and the
 * base's `guest` group for the form token. In each route's `middleware`, in
 * this order and before the body is read: the address budget, then the
 * flags as a guest sees them, then `idempotent` with the caller
 * `ip:{address}` (DEC-0038). A guest over the budget, or with requests
 * closed, gets 429 or 403 whatever they sent.
 */
export function publicFormRoutes(deps: ApiDeps) {
  const forms = () => {
    const group = deps.modules?.requests?.forms;
    if (!group) throw new ApiProblem("unavailable", "Online requests are not configured");
    return group;
  };
  const guest = () => {
    const group = deps.modules?.requests?.guest;
    if (!group) throw new ApiProblem("unavailable", "Online requests are not configured");
    return group;
  };
  const formBudget = rateLimited(deps, "request-form", REQUEST_MESSAGES.tooManyFromAddress);
  const byAddress = idempotent(deps, {
    caller: (c) => `ip:${clientAddress(c)}`,
  });
  const received = {
    description: "Request received, whether it was saved or dropped as a bot's",
    content: json(requestReceivedSchema),
  };
  const refusals = {
    403: problem("Online requests are closed (`details.reason`: module-off)"),
    422: problem("Some fields are not valid, or the form has expired (`formToken`)"),
    429: problem(
      "Too many requests from this address, or from this phone in 24 hours (`details.reason`: phone_limit, with `details.retryAfter`)",
    ),
    ...errorResponses,
  };

  const token = createRoute({
    method: "get",
    path: "/requests/token",
    operationId: "getRequestFormToken",
    tags: ["public"],
    summary: "A form token, fetched when a request form opens",
    middleware: [
      rateLimited(deps, "request-token", REQUEST_MESSAGES.tooManyFromAddress),
      requestsOpen(deps),
    ] as const,
    responses: {
      200: { description: "The form token", content: json(formTokenSchema) },
      403: refusals[403],
      429: problem("Too many tokens from this address"),
      ...errorResponses,
    },
  });
  const room = createRoute({
    method: "post",
    path: "/requests/room",
    operationId: "sendRoomRequest",
    tags: ["public"],
    summary: "A guest asks for a room",
    middleware: [formBudget, requestsOpen(deps, "inn"), byAddress] as const,
    request: { headers: idempotencyHeaders, ...body(publicRoomRequestSchema) },
    responses: { 201: received, ...refusals },
  });
  const lounge = createRoute({
    method: "post",
    path: "/requests/lounge",
    operationId: "sendLoungeRequest",
    tags: ["public"],
    summary: "A guest asks for a lounge table",
    middleware: [formBudget, requestsOpen(deps, "lounge"), byAddress] as const,
    request: {
      headers: idempotencyHeaders,
      ...body(publicLoungeRequestSchema),
    },
    responses: { 201: received, ...refusals },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(token, (c) => c.json({ data: { token: guest().issueToken() } }, 200))
    .openapi(room, async (c) => {
      const submit = forms().room;
      const input = c.req.valid("json");
      const tokenAgeMs = guest().tokenAge(input.formToken);
      const result = await submit(input, { tokenAgeMs }, c.req.raw.headers);
      return c.json({ data: unwrapped(withRetryAfter(c, result)) }, 201);
    })
    .openapi(lounge, async (c) => {
      const submit = forms().lounge;
      const input = c.req.valid("json");
      const tokenAgeMs = guest().tokenAge(input.formToken);
      const result = await submit(input, { tokenAgeMs }, c.req.raw.headers);
      return c.json({ data: unwrapped(withRetryAfter(c, result)) }, 201);
    });
}

/** Sends a phone limit's `details.retryAfter` (seconds) as `Retry-After` too (D5). */
function withRetryAfter<T>(c: Context, result: Result<T, UseCaseError>): Result<T, UseCaseError> {
  const retryAfter = result.ok ? undefined : result.error.details?.retryAfter;
  if (!result.ok && result.error.code === "rate_limited" && typeof retryAfter === "number") {
    c.header("retry-after", String(Math.max(1, Math.ceil(retryAfter))));
  }
  return result;
}
