import type { CsvExport, ReportRangeQuery, TipsReport } from "@waldo/contracts";
import { err, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { money } from "../domain/csv";
import { rangeRefusal, type DateRange } from "../domain/dates";
import { rangeIncludesOpenDay } from "../repositories/days";
import { ownerTips } from "../repositories/tips";
import { csvAnswer, readReport, VIEW_REPORTS, type ReadReportOptions } from "./shared";

/**
 * The tips report and its export (FEATURE-0704; EPIC-07/D10, D14): every
 * owner of a paid bill in the range with their tips (D4), of which cash,
 * and their paid bills.
 */

/** The export's columns, one row per owner of the report, in its order (D14). */
const TIPS_HEADER = ["Staff member", "Role", "Tips (ETB)", "Cash tips (ETB)", "Paid bills"];

/** `reporting.report.view`: the tips report for `from`…`to` (D10). */
export async function tipsReport(
  ctx: Ctx,
  query: ReportRangeQuery,
  options: ReadReportOptions = {},
): Promise<Result<TipsReport, DomainError>> {
  ctx.access.assert(ctx.actor, VIEW_REPORTS);
  const range: DateRange = { from: query.from, to: query.to };
  const refused = rangeRefusal(range);
  if (refused) return err(refused);
  return readReport(
    ctx,
    async (tx) => {
      // One after the other: a snapshot's transaction runs one statement at a time.
      const owners = await ownerTips(tx, range);
      const includesOpenDay = await rangeIncludesOpenDay(tx, range);
      return ok({
        ...range,
        includesOpenDay,
        total: owners.reduce((sum, line) => sum + line.tips, 0),
        owners,
      });
    },
    options,
  );
}

/**
 * `reporting.report.view`: the tips report as CSV, one row per owner, in the
 * report's order (D14). Writes `report.exported` (`tips`) with the range and
 * the row count; if that cannot be written the export fails.
 */
export async function exportTipsReport(
  ctx: Ctx,
  query: ReportRangeQuery,
  options: ReadReportOptions = {},
): Promise<Result<CsvExport, DomainError>> {
  const report = await tipsReport(ctx, query, options);
  if (!report.ok) return report;
  const { from, to, owners } = report.value;
  const rows = owners.map((line) => [
    line.owner.name,
    line.owner.role.name,
    money(line.tips),
    money(line.cashTips),
    line.paidBills,
  ]);
  return csvAnswer(ctx, "tips", { from, to }, { from, to }, TIPS_HEADER, rows);
}
