import type { ReportingExceptionsDeps } from "@waldo/api";
import { exceptionsReport, exportExceptions } from "@waldo/core/reporting";
import { contextFor } from "@/server/context";

/**
 * The exceptions report and its export (FEATURE-0705; EPIC-07/D11, D12,
 * D14), wired from `@waldo/core/reporting`.
 */
export const exceptions: ReportingExceptionsDeps = {
  report: (actor, query, headers) => exceptionsReport(contextFor(actor, headers), query),
  exportCsv: (actor, query, headers) => exportExceptions(contextFor(actor, headers), query),
};
