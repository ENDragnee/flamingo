import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { dashboardSchema } from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { json, problem, unwrapped } from "../../../http";
import { requirePermission } from "../../../middleware/principal";

/**
 * The dashboard (FEATURE-0702, EPIC-07/D6): `deps.modules?.reporting?.dashboard`.
 * `reporting.dashboard.view` runs in `middleware` (D2); the `reporting`
 * flag refuses it with `module-off`.
 */
export function dashboardRoutes(deps: ApiDeps) {
  const group = () => {
    const found = deps.modules?.reporting?.dashboard;
    if (!found) throw new ApiProblem("unavailable", "The dashboard is not configured");
    return found;
  };
  const viewer = requirePermission(deps.guard, "reporting.dashboard.view");

  const dashboard = createRoute({
    method: "get",
    path: "/reports/dashboard",
    operationId: "getDashboard",
    tags: ["reports"],
    summary: "The business day's money, the floor, the stations, the inn and the lounge now",
    middleware: [viewer] as const,
    responses: {
      200: { description: "The dashboard", content: json(dashboardSchema) },
      403: problem("Not allowed, or reports are switched off"),
      503: problem("The dashboard is not configured, or it took too long"),
      ...errorResponses,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook }).openapi(dashboard, async (c) => {
    const result = await group().dashboard(c.var.principal, c.req.raw.headers);
    return c.json({ data: unwrapped(result) }, 200);
  });
}
