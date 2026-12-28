import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../../deps";
import { validationHook } from "../../errors";
import { auditRoutes } from "./routes/audit";
import { dashboardRoutes } from "./routes/dashboard";
import { exceptionsRoutes } from "./routes/exceptions";
import { revenueRoutes } from "./routes/revenue";
import { tipsRoutes } from "./routes/tips";

export type {
  ReportingAuditLogDeps,
  ReportingDashboardDeps,
  ReportingExceptionsDeps,
  ReportingModuleDeps,
  ReportingRevenueDeps,
  ReportingTipsDeps,
} from "./deps";

/**
 * The reporting module's `/api/v1` routes (EPIC-07/D1), one file per
 * feature: the dashboard and the reports under `/reports/` (tag
 * `reports`), the audit log viewer under `/audit` (tag `audit`). Every
 * route lists its permission in `middleware`, so a caller without it, or
 * with reports switched off, gets 403 before the query is read (D2).
 */
export function reportingModule(deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook })
    .route("/", dashboardRoutes(deps))
    .route("/", revenueRoutes(deps))
    .route("/", tipsRoutes(deps))
    .route("/", exceptionsRoutes(deps))
    .route("/", auditRoutes(deps));
}
