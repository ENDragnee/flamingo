import type { ReportingDashboardDeps } from "@waldo/api";
import { getDashboard } from "@waldo/core/reporting";
import { contextFor } from "@/server/context";

/** The dashboard (FEATURE-0702, EPIC-07/D6). */
export const dashboard: ReportingDashboardDeps = {
  dashboard: (actor, headers) => getDashboard(contextFor(actor, headers)),
};
