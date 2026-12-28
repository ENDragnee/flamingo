import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  exceptionsExportQuerySchema,
  exceptionsQuerySchema,
  exceptionsReportSchema,
} from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { csv, csvResponse, json, problem, unwrapped } from "../../../http";
import { requirePermission } from "../../../middleware/principal";

/**
 * The exceptions report (FEATURE-0705, EPIC-07/D11, D12, D14): `deps.modules?.reporting?.exceptions`.
 * `reporting.report.view` runs in `middleware`, before the query is read
 * (D2); the `reporting` flag refuses it with `module-off`.
 */
export function exceptionsRoutes(deps: ApiDeps) {
  const group = () => {
    const found = deps.modules?.reporting?.exceptions;
    if (!found) throw new ApiProblem("unavailable", "The exceptions report is not configured");
    return found;
  };
  const viewer = requirePermission(deps.guard, "reporting.report.view");
  const refusals = {
    403: problem("Not allowed, or reports are switched off"),
    422: problem("A filter is not valid (`from`, `to`, `kinds`, `staffId`, `cursor`)"),
    503: problem("The report is not configured, or it took too long"),
    ...errorResponses,
  };

  const report = createRoute({
    method: "get",
    path: "/reports/exceptions",
    operationId: "getExceptionsReport",
    tags: ["reports"],
    summary:
      "Discounts, comps, voids, rejected rounds, manual payments, overpayments, cash differences and folio reversals, 50 a page, with each kind's totals",
    middleware: [viewer] as const,
    request: { query: exceptionsQuerySchema },
    responses: {
      200: { description: "The exceptions report", content: json(exceptionsReportSchema) },
      ...refusals,
    },
  });
  const exportCsv = createRoute({
    method: "get",
    path: "/reports/exceptions/export",
    operationId: "exportExceptionsReport",
    tags: ["reports"],
    summary:
      "The exceptions report as CSV, at most 10,000 rows, recorded as `report.exported` (D14)",
    middleware: [viewer] as const,
    request: { query: exceptionsExportQuerySchema },
    responses: {
      200: csv("The exceptions report as a CSV file"),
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
