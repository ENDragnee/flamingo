import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  billSchema,
  businessDaySchema,
  currentDaySchema,
  dataEnvelope,
  errorBodySchema,
  moveTabSchema,
  openBillSchema,
  openDaySchema,
  openTabSchema,
} from "@waldo/contracts";
import type { ApiDeps } from "../deps";
import { ApiProblem, errorResponses, validationHook } from "../errors";
import { requirePermission, requirePrincipal } from "../middleware/principal";
import { unwrapped } from "./staff";

const json = <T extends z.ZodType>(schema: T) => ({
  "application/json": { schema: dataEnvelope(schema) },
});
const problem = (description: string) => ({
  description,
  content: { "application/json": { schema: errorBodySchema } },
});
const body = <T extends z.ZodType>(schema: T) => ({
  body: { required: true, content: { "application/json": { schema } } },
});
const idParam = z.object({ id: z.string().min(1) });

/**
 * Table service (EPIC-03): the business day (FEATURE-0302, D2) and bills and
 * tabs (D3). Each use case checks the row rules itself.
 */
export function serviceRoutes(deps: ApiDeps) {
  const service = () => {
    if (!deps.service) throw new ApiProblem("unavailable", "Table service is not configured");
    return deps.service;
  };
  const signedIn = requirePrincipal(deps.guard);
  const refusals = {
    403: problem(
      "Not allowed: no permission, a table assigned to another waiter, or not the bill's owner",
    ),
    404: problem("No such bill or table"),
    409: problem(
      "The day is not open (or already open), the table already has a bill, or the record was already handled",
    ),
    422: problem("Some fields are not valid"),
    ...errorResponses,
  };
  const bill = { description: "The bill with its rounds", content: json(billSchema) };

  const getDay = createRoute({
    method: "get",
    path: "/day",
    operationId: "getCurrentDay",
    tags: ["service"],
    summary: "The open business day, or null before the cashier opens it",
    middleware: [signedIn] as const,
    responses: {
      200: { description: "The open day or null", content: json(currentDaySchema) },
      403: problem("Not allowed"),
      ...errorResponses,
    },
  });
  const openDay = createRoute({
    method: "post",
    path: "/day",
    operationId: "openDay",
    tags: ["service"],
    summary: "Open the business day with the opening float",
    middleware: [requirePermission(deps.guard, "settings.day.open")] as const,
    request: body(openDaySchema),
    responses: {
      201: { description: "The day as opened", content: json(businessDaySchema) },
      ...refusals,
    },
  });

  const openBill = createRoute({
    method: "post",
    path: "/bills",
    operationId: "openBill",
    tags: ["service"],
    summary: "Open a bill on a table, or get the one already open there",
    middleware: [requirePermission(deps.guard, "service.bill.open")] as const,
    request: body(openBillSchema),
    responses: {
      200: { description: "The table's bill, already open", content: json(billSchema) },
      201: { description: "The new bill", content: json(billSchema) },
      ...refusals,
    },
  });
  const getBill = createRoute({
    method: "get",
    path: "/bills/{id}",
    operationId: "getBill",
    tags: ["service"],
    summary: "One bill with its rounds",
    middleware: [signedIn] as const,
    request: { params: idParam },
    responses: { 200: bill, ...refusals },
  });
  const openTab = createRoute({
    method: "post",
    path: "/tabs",
    operationId: "openTab",
    tags: ["service"],
    summary: "Open a tab under a guest name",
    middleware: [requirePermission(deps.guard, "service.bill.open-tab")] as const,
    request: body(openTabSchema),
    responses: { 201: { description: "The new tab", content: json(billSchema) }, ...refusals },
  });
  const moveTab = createRoute({
    method: "post",
    path: "/tabs/{id}/move",
    operationId: "moveTab",
    tags: ["service"],
    summary: "Move one's own tab to a free table; its rounds carry over",
    middleware: [requirePermission(deps.guard, "service.bill.open-tab")] as const,
    request: { params: idParam, ...body(moveTabSchema) },
    responses: { 200: bill, ...refusals },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(getDay, async (c) =>
      c.json({ data: await service().currentDay(c.var.principal) }, 200),
    )
    .openapi(openDay, async (c) => {
      const result = await service().openDay(
        c.var.principal,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 201);
    })
    .openapi(openBill, async (c) => {
      const result = await service().openBill(
        c.var.principal,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      const opened = unwrapped(result);
      return opened.created
        ? c.json({ data: opened.bill }, 201)
        : c.json({ data: opened.bill }, 200);
    })
    .openapi(getBill, async (c) => {
      const result = await service().getBill(c.var.principal, c.req.valid("param").id);
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(openTab, async (c) => {
      const result = await service().openTab(
        c.var.principal,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 201);
    })
    .openapi(moveTab, async (c) => {
      const result = await service().moveTab(
        c.var.principal,
        c.req.valid("param").id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    });
}
