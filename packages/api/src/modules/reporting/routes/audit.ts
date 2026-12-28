import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  auditActorsSchema,
  auditEntryDetailSchema,
  auditEntryParamSchema,
  auditExportQuerySchema,
  auditListQuerySchema,
  auditListSchema,
} from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { csv, csvResponse, json, problem, unwrapped } from "../../../http";
import { requirePermission } from "../../../middleware/principal";

/**
 * The audit log viewer (FEATURE-0706, EPIC-07/D13, D14):
 * `deps.modules?.reporting?.auditLog`. Every route needs `staff.audit.view`
 * in `middleware` (D2). It is `staff`'s, so the `reporting` flag does not
 * switch it off. Read only: nothing here writes an audit entry but the
 * export's `report.exported`. `/audit/actors` and `/audit/export` come
 * before `/audit/{id}`.
 */
export function auditRoutes(deps: ApiDeps) {
  const group = () => {
    const found = deps.modules?.reporting?.auditLog;
    if (!found) throw new ApiProblem("unavailable", "The audit log is not configured");
    return found;
  };
  const viewer = requirePermission(deps.guard, "staff.audit.view");
  const forbidden = { 403: problem("Not allowed") };
  const unavailable = { 503: problem("The audit log is not configured, or it took too long") };
  const invalid = {
    422: problem(
      "A filter is not valid (`from`, `to`, `actorId`, `group`, `actions`, `entityId`, `cursor`)",
    ),
  };

  const list = createRoute({
    method: "get",
    path: "/audit",
    operationId: "listAuditEntries",
    tags: ["audit"],
    summary:
      "Audit entries, newest first, 50 a page, by date, staff member, group, action, record, outcome and category",
    middleware: [viewer] as const,
    request: { query: auditListQuerySchema },
    responses: {
      200: { description: "One page of the audit log", content: json(auditListSchema) },
      ...forbidden,
      ...invalid,
      ...unavailable,
      ...errorResponses,
    },
  });
  const actors = createRoute({
    method: "get",
    path: "/audit/actors",
    operationId: "listAuditActors",
    tags: ["audit"],
    summary: "Every staff account, deactivated ones marked, for the staff filter",
    middleware: [viewer] as const,
    responses: {
      200: { description: "The accounts", content: json(auditActorsSchema) },
      ...forbidden,
      ...unavailable,
      ...errorResponses,
    },
  });
  const exportCsv = createRoute({
    method: "get",
    path: "/audit/export",
    operationId: "exportAuditEntries",
    tags: ["audit"],
    summary: "The audit log as CSV, at most 10,000 rows, recorded as `report.exported` (D14)",
    middleware: [viewer] as const,
    request: { query: auditExportQuerySchema },
    responses: {
      200: csv("The audit log as a CSV file"),
      ...forbidden,
      ...invalid,
      ...unavailable,
      ...errorResponses,
    },
  });
  const entry = createRoute({
    method: "get",
    path: "/audit/{id}",
    operationId: "getAuditEntry",
    tags: ["audit"],
    summary: "One audit entry with its values, changes and request",
    middleware: [viewer] as const,
    request: { params: auditEntryParamSchema },
    responses: {
      200: { description: "The entry", content: json(auditEntryDetailSchema) },
      ...forbidden,
      404: problem("No such entry"),
      422: problem("The id is not an entry's (`id`)"),
      ...unavailable,
      ...errorResponses,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(list, async (c) => {
      const result = await group().list(c.var.principal, c.req.valid("query"), c.req.raw.headers);
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(actors, async (c) => {
      const result = await group().actors(c.var.principal, c.req.raw.headers);
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(exportCsv, async (c) => {
      const result = await group().exportCsv(
        c.var.principal,
        c.req.valid("query"),
        c.req.raw.headers,
      );
      return csvResponse(unwrapped(result));
    })
    .openapi(entry, async (c) => {
      const result = await group().entry(
        c.var.principal,
        c.req.valid("param").id,
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    });
}
