import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { reportRangeQuerySchema, tipsReportSchema } from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { csv, csvResponse, json, problem, unwrapped } from "../../../http";
import { requirePermission } from "../../../middleware/principal";

/**
 * The tips report (FEATURE-0704, EPIC-07/D10, D14): `deps.modules?.reporting?.tips`.
 * `reporting.report.view` runs in `middleware`, before the query is read
 * (D2); the `reporting` flag refuses it with `module-off`.
 */
export function tipsRoutes(deps: ApiDeps) {
  const group = () => {
    const found = deps.modules?.reporting?.tips;
    if (!found) throw new ApiProblem("unavailable", "The tips report is not configured");
    return found;
  };
  const viewer = requirePermission(deps.guard, "reporting.report.view");
  const refusals = {
    403: problem("Not allowed, or reports are switched off"),
    422: problem("A filter is not valid (`from`, `to`)"),
    503: problem("The report is not configured, or it took too long"),
    ...errorResponses,
  };

  const report = createRoute({
    method: "get",
    path: "/reports/tips",
    operationId: "getTipsReport",
    tags: ["reports"],
    summary: "Each owner of a paid bill with their tips, of which cash, and their paid bills",
    middleware: [viewer] as const,
    request: { query: reportRangeQuerySchema },
    responses: {
      200: { description: "The tips report", content: json(tipsReportSchema) },
      ...refusals,
    },
  });
  const exportCsv = createRoute({
    method: "get",
    path: "/reports/tips/export",
    operationId: "exportTipsReport",
    tags: ["reports"],
    summary: "The tips report as CSV, recorded as `report.exported` (D14)",
    middleware: [viewer] as const,
    request: { query: reportRangeQuerySchema },
    responses: {
      200: csv("The tips report as a CSV file"),
      ...refusals,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(report, async (c) => {
      const result = await group().report(c.var.principal, c.req.valid("query"), c.req.raw.headers);
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(exportCsv, async (c) => {
      const result = await group().exportCsv(
        c.var.principal,
        c.req.valid("query"),
        c.req.raw.headers,
      );
      return csvResponse(unwrapped(result));
    });
}
