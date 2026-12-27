import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { openTabSummarySchema, tableBoardSchema, ticketSchema } from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { errorResponses, validationHook } from "../../../errors";
import { idParam, json, problem, unwrapped } from "../../../http";
import { idempotencyHeaders, idempotent } from "../../../middleware/idempotency";
import { requirePermission, requirePrincipal } from "../../../middleware/principal";
import { serviceOf } from "./shared";

/**
 * Serving and the floor (FEATURE-0306, EPIC-03/D6, D8): mark served (with an
 * `Idempotency-Key`, D9), the table board and open tabs.
 */
export function floorRoutes(deps: ApiDeps) {
  const service = serviceOf(deps);
  const signedIn = requirePrincipal(deps.guard);
  const readers = { 403: problem("Not allowed"), ...errorResponses };

  const served = createRoute({
    method: "post",
    path: "/tickets/{id}/served",
    operationId: "markTicketServed",
    tags: ["service"],
    summary: "The bill's owner marks a ready ticket served",
    middleware: [requirePermission(deps.guard, "service.ticket.serve"), idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders },
    responses: {
      200: { description: "The ticket as saved", content: json(ticketSchema) },
      403: problem("Not allowed: not the bill's owner"),
      404: problem("No such ticket"),
      409: problem("The ticket is not ready yet, or was already handled"),
      ...errorResponses,
    },
  });
  const board = createRoute({
    method: "get",
    path: "/floor",
    operationId: "getTableBoard",
    tags: ["service"],
    summary: "Every live table by section, with its bill's status and total",
    middleware: [signedIn] as const,
    responses: {
      200: { description: "The table board", content: json(tableBoardSchema) },
      ...readers,
    },
  });
  const tabs = createRoute({
    method: "get",
    path: "/tabs",
    operationId: "listOpenTabs",
    tags: ["service"],
    summary: "Open tabs, oldest first, with owner, total and when each was opened",
    middleware: [signedIn] as const,
    responses: {
      200: { description: "Open tabs", content: json(z.array(openTabSummarySchema)) },
      ...readers,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(served, async (c) => {
      const result = await service().markServed(
        c.var.principal,
        c.req.valid("param").id,
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(board, async (c) => c.json({ data: await service().tableBoard(c.var.principal) }, 200))
    .openapi(tabs, async (c) => c.json({ data: await service().openTabs(c.var.principal) }, 200));
}
