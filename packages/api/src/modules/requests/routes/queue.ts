import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  declineRequestSchema,
  requestDetailSchema,
  requestListQuerySchema,
  requestListSchema,
  requestSchema,
} from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { body, idParam, json, problem, unwrapped } from "../../../http";
import { idempotencyHeaders, idempotent } from "../../../middleware/idempotency";
import { requirePermission } from "../../../middleware/principal";

/**
 * The request queue, one request and decline (FEATURE-0803; EPIC-08/D9,
 * D10, D13): `deps.modules?.requests?.queue`. Each route lists its
 * permission in `middleware`, before the query or body is read, so a waiter
 * or a switched-off `requests` gets 403 even for a bad one (D8). Decline
 * accepts an `Idempotency-Key`.
 */
export function queueRoutes(deps: ApiDeps) {
  const queue = () => {
    const group = deps.modules?.requests?.queue;
    if (!group) throw new ApiProblem("unavailable", "The request queue is not configured");
    return group;
  };
  const viewer = requirePermission(deps.guard, "requests.request.view");
  const handler = requirePermission(deps.guard, "requests.request.handle");
  const refusals = {
    403: problem("Not allowed, or requests are switched off"),
    404: problem("No such request"),
    422: problem("Some fields are not valid, or the cursor is not this list's"),
    ...errorResponses,
  };

  const list = createRoute({
    method: "get",
    path: "/requests",
    operationId: "listRequests",
    tags: ["requests"],
    summary: "Open requests oldest first, or decided ones newest first, 50 a page",
    middleware: [viewer] as const,
    request: { query: requestListQuerySchema },
    responses: {
      200: {
        description: "A page of requests, and the open counts",
        content: json(requestListSchema),
      },
      ...refusals,
    },
  });
  const getOne = createRoute({
    method: "get",
    path: "/requests/{id}",
    operationId: "getRequest",
    tags: ["requests"],
    summary: "One request, with what its booking or reservation form starts from",
    middleware: [viewer] as const,
    request: { params: idParam },
    responses: {
      200: { description: "The request", content: json(requestDetailSchema) },
      ...refusals,
    },
  });
  const decline = createRoute({
    method: "post",
    path: "/requests/{id}/decline",
    operationId: "declineRequest",
    tags: ["requests"],
    summary: "Decline an open request with a reason for staff",
    middleware: [handler, idempotent(deps)] as const,
    request: {
      params: idParam,
      headers: idempotencyHeaders,
      ...body(declineRequestSchema),
    },
    responses: {
      200: {
        description: "The request as declined",
        content: json(requestSchema),
      },
      409: problem("Already decided (`details.reason`: not_open), or changed since it was loaded"),
      ...refusals,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(list, async (c) => {
      const result = await queue().list(c.var.principal, c.req.valid("query"), c.req.raw.headers);
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(getOne, async (c) => {
      const { id } = c.req.valid("param");
      const result = await queue().get(c.var.principal, id, c.req.raw.headers);
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(decline, async (c) => {
      const { id } = c.req.valid("param");
      const result = await queue().decline(
        c.var.principal,
        id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    });
}
