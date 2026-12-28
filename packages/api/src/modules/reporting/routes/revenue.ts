import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { reportRangeQuerySchema, revenueReportSchema } from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { csv, csvResponse, json, problem, unwrapped } from "../../../http";
import { requirePermission } from "../../../middleware/principal";

/**
 * The revenue report (FEATURE-0703, EPIC-07/D8, D9, D14): `deps.modules?.reporting?.revenue`.
 * `reporting.report.view` runs in `middleware`, before the query is read
 * (D2); the `reporting` flag refuses it with `module-off`.
 */
export function revenueRoutes(deps: ApiDeps) {
  const group = () => {
    const found = deps.modules?.reporting?.revenue;
    if (!found) throw new ApiProblem("unavailable", "The revenue report is not configured");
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
    path: "/reports/revenue",
    operationId: "getRevenueReport",
    tags: ["reports"],
    summary:
      "Revenue with bar, kitchen and rooms, by owner, section and day, the period before, best sellers and money received",
    middleware: [viewer] as const,
    request: { query: reportRangeQuerySchema },
    responses: {
      200: { description: "The revenue report", content: json(revenueReportSchema) },
      ...refusals,
    },
  });
  const exportCsv = createRoute({
    method: "get",
    path: "/reports/revenue/export",
    operationId: "exportRevenueReport",
    tags: ["reports"],
    summary: "The revenue report as CSV, recorded as `report.exported` (D14)",
    middleware: [viewer] as const,
    request: { query: reportRangeQuerySchema },
    responses: {
      200: csv("The revenue report as a CSV file"),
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
