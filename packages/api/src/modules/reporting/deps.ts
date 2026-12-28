import type { StaffActor } from "@waldo/capabilities";
import type {
  AuditActors,
  AuditEntryDetail,
  AuditExportQuery,
  AuditList,
  AuditListQuery,
  CsvExport,
  DashboardView,
  ExceptionsExportQuery,
  ExceptionsQuery,
  ExceptionsReport,
  ReportRangeQuery,
  RevenueReport,
  TipsReport,
} from "@waldo/contracts";
import type { Result } from "@waldo/shared";
import type { UseCaseError } from "../../deps";

/*
 * Reports and the audit log viewer (EPIC-07), one group per feature so each
 * is built and wired on its own. Every call is read-only but the exports,
 * which write `report.exported`. Each call checks its permission itself
 * (DEC-0017, D2), as the route's middleware already did; `headers` are the
 * request's, for the audit entries. A group the app leaves out answers
 * `unavailable`. Changing a signature here is a shared edit: tell the
 * coordinator.
 */

/** The dashboard (FEATURE-0702; D6). */
export interface ReportingDashboardDeps {
  /** `reporting.dashboard.view`. */
  dashboard(actor: StaffActor, headers: Headers): Promise<Result<DashboardView, UseCaseError>>;
}

/** The revenue report and money received (FEATURE-0703; D8, D9, D14). */
export interface ReportingRevenueDeps {
  /** `reporting.report.view`. */
  report(
    actor: StaffActor,
    query: ReportRangeQuery,
    headers: Headers,
  ): Promise<Result<RevenueReport, UseCaseError>>;
  /** `reporting.report.view`; one row per date; writes `report.exported` (`revenue`). */
  exportCsv(
    actor: StaffActor,
    query: ReportRangeQuery,
    headers: Headers,
  ): Promise<Result<CsvExport, UseCaseError>>;
}

/** The tips report (FEATURE-0704; D10, D14). */
export interface ReportingTipsDeps {
  /** `reporting.report.view`. */
  report(
    actor: StaffActor,
    query: ReportRangeQuery,
    headers: Headers,
  ): Promise<Result<TipsReport, UseCaseError>>;
  /** `reporting.report.view`; one row per owner; writes `report.exported` (`tips`). */
  exportCsv(
    actor: StaffActor,
    query: ReportRangeQuery,
    headers: Headers,
  ): Promise<Result<CsvExport, UseCaseError>>;
}

/** The exceptions report (FEATURE-0705; D11, D12, D14). */
export interface ReportingExceptionsDeps {
  /** `reporting.report.view`; 50 a page, with the totals per kind. */
  report(
    actor: StaffActor,
    query: ExceptionsQuery,
    headers: Headers,
  ): Promise<Result<ExceptionsReport, UseCaseError>>;
  /** `reporting.report.view`; at most 10,000 rows; writes `report.exported` (`exceptions`). */
  exportCsv(
    actor: StaffActor,
    query: ExceptionsExportQuery,
    headers: Headers,
  ): Promise<Result<CsvExport, UseCaseError>>;
}

/** The audit log viewer (FEATURE-0706; D12 to D14). The `reporting` flag does not switch it off. */
export interface ReportingAuditLogDeps {
  /** `staff.audit.view`; 50 a page, newest first. */
  list(
    actor: StaffActor,
    query: AuditListQuery,
    headers: Headers,
  ): Promise<Result<AuditList, UseCaseError>>;
  /** `staff.audit.view`; `id` is the entry's `BigInt` in digits; `not_found` when there is none. */
  entry(
    actor: StaffActor,
    id: string,
    headers: Headers,
  ): Promise<Result<AuditEntryDetail, UseCaseError>>;
  /** `staff.audit.view`; every account, for the staff filter. */
  actors(actor: StaffActor, headers: Headers): Promise<Result<AuditActors, UseCaseError>>;
  /** `staff.audit.view`; at most 10,000 rows; writes `report.exported` (`audit`). */
  exportCsv(
    actor: StaffActor,
    query: AuditExportQuery,
    headers: Headers,
  ): Promise<Result<CsvExport, UseCaseError>>;
}

/** The reporting module's groups (EPIC-07/D1): one per lane. */
export interface ReportingModuleDeps {
  dashboard?: ReportingDashboardDeps;
  revenue?: ReportingRevenueDeps;
  tips?: ReportingTipsDeps;
  exceptions?: ReportingExceptionsDeps;
  auditLog?: ReportingAuditLogDeps;
}
