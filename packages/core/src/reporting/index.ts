/**
 * The `reporting` module (EPIC-07/D1): the dashboard, the revenue, tips and
 * exceptions reports, the audit log viewer and their CSV exports. It owns
 * no model and writes nothing but `report.exported` entries: its
 * repositories read the other modules' tables. Its use cases arrive feature
 * by feature, each from its own file in `services/`, with one export line
 * here. No module imports `reporting`.
 */
export { getDashboard } from "./services/dashboard";

export { exportRevenueCsv, revenueLineShares, revenueReport } from "./services/revenue";

export { exportTipsReport, tipsReport } from "./services/tips";

export { exceptionsReport, exportExceptions } from "./services/exceptions";

export {
  auditActors,
  auditEntry,
  changesText,
  exportAuditEntries,
  listAuditEntries,
} from "./services/audit-log";

/** Read-only figures of D4 and D9, for checks that compare a report with them. */
export {
  countedBillPayments,
  countedBillTotals,
  moneyReceived,
  roomNightTotals,
  type CountedBillPayment,
  type DayFilter,
} from "./repositories/money";
export {
  dashboardDay,
  daysInRange,
  rangeIncludesOpenDay,
  type ReportDay,
} from "./repositories/days";
export { readReport, STATEMENT_TIMEOUT_MS, type ReadReportOptions } from "./services/shared";

export { allocate, type AllocatedLine, type AllocationLine } from "./domain/allocation";
export { actionFilter, actionsOfGroup, groupOfAction } from "./domain/audit-groups";
export {
  decodeCursor,
  encodeCursor,
  type AuditKey,
  type CursorList,
  type ExceptionsKey,
} from "./domain/cursor";
export {
  exportFilename,
  instant,
  money,
  plain,
  toCsv,
  type CsvCell,
  type CsvValue,
} from "./domain/csv";
export {
  addDays,
  currentBusinessDate,
  datesOf,
  daysIn,
  inRange,
  instantsOf,
  localDateAt,
  presetRange,
  previousRange,
  rangeRefusal,
  REPORT_PRESETS,
  startOfLocalDate,
  type DateRange,
  type LocalDate,
  type ReportPreset,
} from "./domain/dates";
export {
  EXCEPTION_KINDS,
  EXCEPTION_LABELS,
  kindRank,
  kindsOf,
  type ExceptionKind,
} from "./domain/exceptions";
export type { Ctx, DomainError } from "../context";
