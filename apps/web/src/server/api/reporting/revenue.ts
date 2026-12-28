import type { ReportingRevenueDeps } from "@waldo/api";
import { exportRevenueCsv, revenueReport } from "@waldo/core/reporting";
import { contextFor } from "@/server/context";

/**
 * The revenue report and its export (FEATURE-0703; EPIC-07/D8, D9, D14),
 * from `@waldo/core/reporting`. The export records `report.exported` with
 * the request's headers.
 */
export const revenue: ReportingRevenueDeps = {
  report: (actor, query, headers) => revenueReport(contextFor(actor, headers), query),
  exportCsv: (actor, query, headers) => exportRevenueCsv(contextFor(actor, headers), query),
};
