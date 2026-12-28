import type { AuditJson } from "@waldo/audit";
import { MAX_EXPORT_ROWS, REPORT_MESSAGES, type CsvExport, type ReportKey } from "@waldo/contracts";
import type { Db, Tx } from "@waldo/db";
import { err, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { withTx } from "../../transaction";
import { exportFilename, toCsv, type CsvCell } from "../domain/csv";
import { currentBusinessDate, fieldRefusal, type DateRange, type LocalDate } from "../domain/dates";
import { openReportDay, reportSettings } from "../repositories/days";
import { isStatementTimeout, startSnapshot } from "../repositories/snapshot";

/**
 * What every reporting use case shares (EPIC-07/D1, D2, D14). Each
 * feature's use cases are in a file of their own beside this one.
 */

// ── Permissions (D2) ──────────────────────────────────────────────────────
// Each use case checks its own with `ctx.access.assert` before it reads,
// as the route already did (DEC-0017). The `reporting` flag refuses the
// first two with `module-off`; the audit log is `staff`'s and stays.

/** The dashboard (D6). */
export const VIEW_DASHBOARD = "reporting.dashboard.view";
/** The revenue, tips and exceptions reports and their exports (D8 to D11, D14). */
export const VIEW_REPORTS = "reporting.report.view";
/** The audit log viewer and its export (D13, D14). */
export const VIEW_AUDIT = "staff.audit.view";

// ── Refusals (D16) ────────────────────────────────────────────────────────

/** The statement timeout cut a query off (D1). */
export const REPORT_TIMEOUT: DomainError = {
  code: "unavailable",
  message: REPORT_MESSAGES.timeout,
};
/** A cursor this list did not give (D12). */
export const BAD_CURSOR: DomainError = fieldRefusal("cursor", REPORT_MESSAGES.badCursor);
/** An export over `MAX_EXPORT_ROWS` rows (D14). */
export const TOO_MANY_ROWS: DomainError = fieldRefusal("to", REPORT_MESSAGES.tooManyRows);

// ── The snapshot (D1) ─────────────────────────────────────────────────────

/** Each statement's limit in a report's snapshot (D1). */
export const STATEMENT_TIMEOUT_MS = 10_000;

export interface ReadReportOptions {
  /** For tests; the default is D1's 10 seconds. */
  statementTimeoutMs?: number;
}

/**
 * Runs `read` in one `REPEATABLE READ READ ONLY` transaction with a
 * statement timeout (D1), so the parts of an answer add up even while
 * payments arrive. A query cut off by the timeout answers `unavailable`,
 * "This report took too long. Choose a shorter range." Check the permission
 * before calling it.
 */
export async function readReport<T>(
  ctx: Pick<Ctx, "db">,
  read: (db: Tx) => Promise<Result<T, DomainError>>,
  options: ReadReportOptions = {},
): Promise<Result<T, DomainError>> {
  const timeoutMs = options.statementTimeoutMs ?? STATEMENT_TIMEOUT_MS;
  try {
    return await withTx(
      ctx.db,
      async (tx) => {
        await startSnapshot(tx, timeoutMs);
        return read(tx);
      },
      // Longer than the statement timeout, so the database's own limit answers first.
      { isolationLevel: "RepeatableRead", timeout: timeoutMs * 3 + 5_000, maxWait: 10_000 },
    );
  } catch (error) {
    if (isStatementTimeout(error)) return err(REPORT_TIMEOUT);
    throw error;
  }
}

// ── Dates (D3) ────────────────────────────────────────────────────────────

/**
 * The current business date (D3): the open day's, or the venue's calendar
 * date by `ctx.clock` when no day is open. With the venue's zone, for the
 * dates the audit log reads.
 */
export async function currentDateOf(
  ctx: Pick<Ctx, "clock">,
  db: Db | Tx,
): Promise<{ current: LocalDate; timezone: string }> {
  const [settings, open] = [await reportSettings(db), await openReportDay(db)];
  return {
    current: currentBusinessDate(open, ctx.clock.now(), settings.timezone),
    timezone: settings.timezone,
  };
}

// ── Exports (D14) ─────────────────────────────────────────────────────────

/** What `report.exported` calls each report. */
const REPORT_LABELS: Record<ReportKey, string> = {
  revenue: "Revenue report",
  tips: "Tips report",
  exceptions: "Exceptions report",
  audit: "Audit log",
};

/**
 * Writes `report.exported` at once, in a transaction of its own (category
 * `security`; entity `report`, id the report's key; `after` the filters and
 * the row count). If it cannot be written the export fails (D14): the error
 * is thrown, not returned.
 */
export async function recordExport(
  ctx: Ctx,
  report: ReportKey,
  filters: { [key: string]: AuditJson },
  rows: number,
): Promise<void> {
  await withTx(ctx.db, (tx) =>
    ctx.audit.inTransaction(tx, {
      action: "report.exported",
      target: { type: "report", id: report, label: REPORT_LABELS[report] },
      actor: { id: ctx.actor.id, label: ctx.actor.name },
      category: "security",
      after: { ...filters, rows },
      request: ctx.request,
    }),
  );
}

/**
 * The CSV answer of an export (D14): refuses more than 10,000 rows with
 * `validation` on `to`, else records `report.exported` and gives the file.
 * Read at most `MAX_EXPORT_ROWS + 1` rows, so the refusal can tell. Call it
 * after `readReport` has returned, outside the read-only snapshot.
 */
export async function csvAnswer(
  ctx: Ctx,
  report: ReportKey,
  range: DateRange,
  filters: { [key: string]: AuditJson },
  header: readonly string[],
  rows: readonly (readonly CsvCell[])[],
): Promise<Result<CsvExport, DomainError>> {
  if (rows.length > MAX_EXPORT_ROWS) return err(TOO_MANY_ROWS);
  const content = toCsv(header, rows);
  await recordExport(ctx, report, filters, rows.length);
  return ok({ filename: exportFilename(report, range), content, rows: rows.length });
}
