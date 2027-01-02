import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  closeDaySchema,
  closedDayListQuerySchema,
  closedDayListSchema,
  closedDaySchema,
  dayClosePreviewSchema,
} from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { errorResponses, validationHook } from "../../../errors";
import { body, idParam, json, problem, unwrapped } from "../../../http";
import { idempotencyHeaders, idempotent } from "../../../middleware/idempotency";
import { requirePermission } from "../../../middleware/principal";
import { billingOf } from "./shared";

/**
 * Day close (FEATURE-0406, EPIC-04/D7; DEC-0008, DEC-0009): the preview, the
 * close with the cash count, the closed days and one's record, all
 * `settings.day.close`. Closing accepts an `Idempotency-Key` (D14).
 */
export function dayCloseRoutes(deps: ApiDeps) {
  const billing = billingOf(deps);
  const closer = requirePermission(deps.guard, "settings.day.close");
  const refusals = {
    403: problem("Not allowed"),
    404: problem("No such closed day"),
    409: problem(
      "No day is open (`day_not_open`), a bill or tab is open (`open_bills`, `details.openBills`), or the day was just closed",
    ),
    422: problem("Some fields are not valid, or the count differs and there is no note"),
    ...errorResponses,
  };

  const preview = createRoute({
    method: "get",
    path: "/day/close",
    operationId: "getDayClosePreview",
    tags: ["billing"],
    summary: "What closing the open day would record: open bills, totals, expected cash",
    middleware: [closer] as const,
    responses: {
      200: { description: "The close preview", content: json(dayClosePreviewSchema) },
      ...refusals,
    },
  });
  const close = createRoute({
    method: "post",
    path: "/day/close",
    operationId: "closeDay",
    tags: ["billing"],
    summary: "Close the open day with the counted cash and, for a difference, a note",
    middleware: [closer, idempotent(deps)] as const,
    request: { headers: idempotencyHeaders, ...body(closeDaySchema) },
    responses: {
      201: { description: "The closed day's record", content: json(closedDaySchema) },
      ...refusals,
    },
  });
  const closedDays = createRoute({
    method: "get",
    path: "/days",
    operationId: "listClosedDays",
    tags: ["billing"],
    summary: "The closed days with their cash counts, newest first",
    middleware: [closer] as const,
    request: { query: closedDayListQuerySchema },
    responses: {
      200: { description: "One page of closed days", content: json(closedDayListSchema) },
      403: problem("Not allowed"),
      422: problem("The cursor is not this list's"),
      ...errorResponses,
    },
  });
  const closedDay = createRoute({
    method: "get",
    path: "/days/{id}",
    operationId: "getClosedDay",
    tags: ["billing"],
    summary: "A closed day's totals, cash count, difference and note, read-only",
    middleware: [closer] as const,
    request: { params: idParam },
    responses: {
      200: { description: "The closed day's record", content: json(closedDaySchema) },
      ...refusals,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(preview, async (c) => {
      const result = await billing().dayClosePreview(c.var.principal);
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(close, async (c) => {
      const result = await billing().closeDay(
        c.var.principal,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 201);
    })
    .openapi(closedDays, async (c) => {
      const result = await billing().listClosedDays(c.var.principal, c.req.valid("query"));
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(closedDay, async (c) => {
      const result = await billing().getClosedDay(c.var.principal, c.req.valid("param").id);
      return c.json({ data: unwrapped(result) }, 200);
    });
}
