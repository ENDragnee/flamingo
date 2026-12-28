import {
  MAX_EXPORT_ROWS,
  REPORT_PAGE_SIZE,
  type CsvExport,
  type ExceptionsExportQuery,
  type ExceptionsQuery,
  type ExceptionsReport,
  type ExceptionView,
  type PaymentMethod,
} from "@waldo/contracts";
import { err, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { folioLabel } from "../../inn";
import { billLabel, REJECT_REASON_TEXT } from "../../service";
import { instant, money, plain, type CsvCell } from "../domain/csv";
import { decodeCursor, encodeCursor, type ExceptionsKey } from "../domain/cursor";
import type { DateRange } from "../domain/dates";
import { EXCEPTION_LABELS, kindsOf } from "../domain/exceptions";
import { rangeIncludesOpenDay, reportSettings } from "../repositories/days";
import {
  exceptionRows,
  exceptionTotals,
  type ExceptionRow,
  type ExceptionsFilter,
} from "../repositories/exceptions";
import { BAD_CURSOR, csvAnswer, readReport, VIEW_REPORTS } from "./shared";

/**
 * The exceptions report and its export (EPIC-07/D11, D12, D14): every
 * discount, comp, void, rejected round, manual payment, overpayment, cash
 * difference and folio reversal of a range, newest first, 50 a page, with
 * each kind's count and total over the whole filter.
 */

const filterOf = (query: ExceptionsExportQuery): ExceptionsFilter => ({
  range: { from: query.from, to: query.to },
  kinds: kindsOf(query.kinds),
  staffId: query.staffId ?? null,
});

const person = (id: string | null, name: string | null) =>
  id !== null && name !== null ? { id, name } : null;

/** The bill's label (`billLabel`, else "Bill 12") or the folio's (`folioLabel`). */
function labelOf(row: ExceptionRow): string | null {
  if (row.billId !== null) {
    const bill = {
      table: row.tableLabel === null ? null : { label: row.tableLabel },
      tabName: row.tabName,
    };
    return billLabel(bill) || `Bill ${row.billNumber}`;
  }
  if (row.folioId !== null && row.guestName !== null) {
    const room = row.roomNumber === null ? null : { number: row.roomNumber };
    return folioLabel({ booking: { guest: { fullName: row.guestName }, room } });
  }
  return null;
}

/** A rejection's reason as the cashier chose it, "Item unavailable". */
function reasonOf(row: ExceptionRow): string | null {
  if (row.kind !== "rejected_round" || row.reason === null) return row.reason;
  return REJECT_REASON_TEXT[row.reason as keyof typeof REJECT_REASON_TEXT] ?? row.reason;
}

function viewOf(row: ExceptionRow): ExceptionView {
  return {
    id: row.id,
    kind: row.kind,
    date: row.date,
    at: row.at.toISOString(),
    staff: person(row.staffId, row.staffName),
    amount: row.amount,
    reason: reasonOf(row),
    label: labelOf(row),
    billId: row.billId,
    folioId: row.folioId,
    item: row.item,
    approvedBy: person(row.approvedById, row.approvedByName),
    owner: person(row.ownerId, row.ownerName),
    roundNumber: row.roundNumber,
    note: row.note,
    method: row.method as PaymentMethod | null,
    reference: row.reference,
    reviewedBy: person(row.reviewedById, row.reviewedByName),
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    expectedCash: row.expectedCash,
    countedCash: row.countedCash,
    reversedKind: row.reversedKind,
    movedTo: row.movedTo,
  };
}

const keyOf = (row: ExceptionRow): ExceptionsKey => ({ at: row.at, kind: row.kind, id: row.id });

/**
 * `GET /reports/exceptions` (D11, D12; `reporting.report.view`): one page
 * after `cursor`, read in one snapshot with the totals. A cursor this list
 * did not give is `validation` on `cursor`.
 */
export async function exceptionsReport(
  ctx: Ctx,
  query: ExceptionsQuery,
): Promise<Result<ExceptionsReport, DomainError>> {
  ctx.access.assert(ctx.actor, VIEW_REPORTS);
  let after: ExceptionsKey | null = null;
  if (query.cursor !== undefined) {
    after = decodeCursor("exceptions", query.cursor);
    if (!after) return err(BAD_CURSOR);
  }
  const filter = filterOf(query);
  return readReport(ctx, async (tx) => {
    // One after the other: a snapshot's transaction runs one statement at a time.
    const { timezone } = await reportSettings(tx);
    const rows = await exceptionRows(tx, filter, timezone, {
      after,
      limit: REPORT_PAGE_SIZE + 1,
    });
    const totals = await exceptionTotals(tx, filter, timezone);
    const includesOpenDay = await rangeIncludesOpenDay(tx, filter.range);
    const page = rows.slice(0, REPORT_PAGE_SIZE);
    const last = page.at(-1);
    return ok({
      from: filter.range.from,
      to: filter.range.to,
      includesOpenDay,
      exceptions: page.map(viewOf),
      totals: filter.kinds.map((kind) => ({
        kind,
        count: totals.get(kind)?.count ?? 0,
        amount: totals.get(kind)?.amount ?? 0,
      })),
      nextCursor:
        rows.length > REPORT_PAGE_SIZE && last ? encodeCursor("exceptions", keyOf(last)) : null,
    });
  });
}

/** The export's columns (D14), one row per exception in the list's order. */
const HEADER = [
  "Date",
  "Time",
  "Kind",
  "Staff member",
  "Amount (ETB)",
  "Reason",
  "Bill or folio",
  "Item",
  "Approved by",
  "Owner",
  "Round",
  "Note",
  "Method",
  "Reference",
  "Reviewed by",
  "Reviewed at",
  "Expected cash (ETB)",
  "Counted cash (ETB)",
  "Line reversed",
  "Moved to room",
] as const;

const amountCell = (santim: number | null): CsvCell => (santim === null ? null : money(santim));

/** One CSV row: amounts, dates, kinds and methods as the code writes them; typed text escaped. */
function csvRow(view: ExceptionView, timezone: string): CsvCell[] {
  return [
    plain(view.date),
    instant(new Date(view.at), timezone),
    plain(EXCEPTION_LABELS[view.kind]),
    view.staff?.name,
    amountCell(view.amount),
    view.reason,
    view.label,
    view.item,
    view.approvedBy?.name,
    view.owner?.name,
    view.roundNumber,
    view.note,
    view.method === null ? null : plain(view.method),
    view.reference,
    view.reviewedBy?.name,
    view.reviewedAt === null ? null : instant(new Date(view.reviewedAt), timezone),
    amountCell(view.expectedCash),
    amountCell(view.countedCash),
    view.reversedKind === null ? null : plain(view.reversedKind),
    view.movedTo,
  ];
}

/**
 * `GET /reports/exceptions/export` (D14; `reporting.report.view`): the
 * list's filters, every row, at most 10,000 (more is `validation` on
 * `to`), recorded as `report.exported` with `entityId` `exceptions`.
 */
export async function exportExceptions(
  ctx: Ctx,
  query: ExceptionsExportQuery,
): Promise<Result<CsvExport, DomainError>> {
  ctx.access.assert(ctx.actor, VIEW_REPORTS);
  const filter = filterOf(query);
  const read = await readReport(ctx, async (tx) => {
    const { timezone } = await reportSettings(tx);
    const rows = await exceptionRows(tx, filter, timezone, {
      after: null,
      limit: MAX_EXPORT_ROWS + 1,
    });
    return ok({ rows, timezone });
  });
  if (!read.ok) return err(read.error);
  const { rows, timezone } = read.value;
  const range: DateRange = filter.range;
  return csvAnswer(
    ctx,
    "exceptions",
    range,
    {
      from: range.from,
      to: range.to,
      kinds: query.kinds ? [...filter.kinds] : null,
      staffId: filter.staffId,
    },
    HEADER,
    rows.map((row) => csvRow(viewOf(row), timezone)),
  );
}
