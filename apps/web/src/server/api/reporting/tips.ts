import type { ReportingTipsDeps } from "@waldo/api";
import { exportTipsReport, tipsReport } from "@waldo/core/reporting";
import { contextFor } from "@/server/context";

/** The tips report and its export (FEATURE-0704), wired from `@waldo/core/reporting`. */
export const tips: ReportingTipsDeps = {
  report: (actor, query, headers) => tipsReport(contextFor(actor, headers), query),
  exportCsv: (actor, query, headers) => exportTipsReport(contextFor(actor, headers), query),
};
