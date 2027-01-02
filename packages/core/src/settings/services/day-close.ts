import {
  BAD_PAGE_CURSOR,
  CLOSED_DAYS_PAGE_SIZE,
  type ClosedDayList,
  type ClosedDayListQuery,
  type ClosedDayView,
  type CloseDay,
  type DayClosePreview,
  type DayMethodTotalView,
  type OpenBillBlockingClose,
} from "@waldo/contracts";
import type { Db, Tx } from "@waldo/db";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { RECORD_CHANGED, withTx } from "../../transaction";
import { decodeClosedDayCursor, encodeClosedDayCursor } from "../domain/cursor";
import { expectedCashOf, inMethodOrder, openBillTotal, totalsByMethod } from "../domain/day-close";
import {
  closedDayPage,
  countedPayments,
  findOpenDay,
  insertMethodTotals,
  isClosedDay,
  lockDay,
  markClosed,
  openDayOf,
  readClosedDay,
} from "../repositories/business-days";
import { openBillRows } from "../repositories/open-bills";
import { dayView } from "./business-day";

const CLOSE = "settings.day.close";

const DAY_NOT_OPEN: DomainError = {
  code: "conflict",
  message: "No business day is open",
  details: { reason: "day_not_open" },
};
const DAY_NOT_FOUND: DomainError = { code: "not_found", message: "No such closed day" };
const BAD_CURSOR: DomainError = {
  code: "validation",
  message: BAD_PAGE_CURSOR,
  fields: [{ field: "cursor", messages: [BAD_PAGE_CURSOR] }],
};

/**
 * The day's takings by method (EPIC-04/D7): every payment on the day, on
 * bill parts and folios alike, overpayments left out (ARCH-009 §6). A
 * method appears once it took money.
 */
async function methodTotals(db: Db | Tx, dayId: string): Promise<DayMethodTotalView[]> {
  return totalsByMethod(await countedPayments(db, dayId));
}

/**
 * Every open bill and tab, whatever its day, each with its label, owner and
 * total (spec "Tab still open"). The total is the approved and served
 * lines less the applied adjustments' amounts as last worked out.
 */
async function openBills(db: Db | Tx): Promise<OpenBillBlockingClose[]> {
  const bills = await openBillRows(db);
  return bills.map((bill) => ({
    id: bill.id,
    number: bill.number,
    kind: bill.kind,
    label: bill.table?.label ?? bill.tabName ?? "",
    owner: bill.owner,
    total: openBillTotal(
      bill.rounds.flatMap((round) => round.items),
      bill.adjustments,
    ),
  }));
}

/**
 * What closing the open day would record (EPIC-04/D7): the open bills and
 * tabs that keep it open, the totals by method, and expected cash.
 * `settings.day.close`.
 */
export async function dayClosePreview(ctx: Ctx): Promise<Result<DayClosePreview, DomainError>> {
  ctx.access.assert(ctx.actor, CLOSE);
  const day = await findOpenDay(ctx.db);
  if (!day) return err(DAY_NOT_OPEN);
  const totals = await methodTotals(ctx.db, day.id);
  return ok({
    day: dayView(day),
    openBills: await openBills(ctx.db),
    totals,
    expectedCash: expectedCashOf(day.openingFloat, totals),
  });
}

/**
 * Closes the open business day with the cash count (EPIC-04/D7; DEC-0008,
 * DEC-0009), in one transaction holding the day's row lock: refused with
 * `open_bills` and the list while a bill or tab is open; refused with
 * `validation` on `note` when the count differs from expected cash and no
 * note is given; then one `DayMethodTotal` per method that took money,
 * written while the day is still open (`day_method_total_frozen`), and a
 * conditional update `open → closed` with the count and its difference. Of
 * two cashiers closing at once, the second gets `record_changed`. Audited
 * as `day.closed`; signals `day.changed` on `cashier` and `floor`.
 */
export async function closeDay(
  ctx: Ctx,
  input: CloseDay,
): Promise<Result<ClosedDayView, DomainError>> {
  ctx.access.assert(ctx.actor, CLOSE);
  const note = input.note ? input.note : null;

  return withTx(ctx.db, async (tx): Promise<Result<ClosedDayView, DomainError>> => {
    const open = await openDayOf(tx);
    if (!open) return err(DAY_NOT_OPEN);
    const row = await lockDay(tx, open.id);
    if (!row || row.status !== "open") return err(RECORD_CHANGED);

    const blocking = await openBills(tx);
    if (blocking.length > 0) {
      const labels = blocking.map((bill) => bill.label).join(", ");
      return err({
        code: "conflict",
        message: `Close every bill and tab first: ${labels}`,
        details: { reason: "open_bills", openBills: blocking },
      });
    }

    const totals = await methodTotals(tx, open.id);
    const expectedCash = expectedCashOf(row.openingFloat, totals);
    const cashDifference = input.countedCash - expectedCash;
    if (cashDifference !== 0 && note === null) {
      return err({
        code: "validation",
        message: "Some fields are not valid",
        fields: [
          {
            field: "note",
            messages: [
              `The drawer is ${cashDifference < 0 ? "short" : "over"}: say why before closing`,
            ],
          },
        ],
        details: { expectedCash, cashDifference },
      });
    }

    await insertMethodTotals(tx, open.id, totals);
    const closed = await markClosed(tx, open.id, {
      closedAt: ctx.clock.now(),
      closedById: ctx.actor.id,
      expectedCash,
      countedCash: input.countedCash,
      cashDifference,
      closeNote: note,
    });
    if (!closed.ok) return closed;

    const view = await closedDayView(tx, open.id);
    await ctx.audit.inTransaction(tx, {
      action: "day.closed",
      target: { type: "business-day", id: open.id, label: `Day ${view.day.number}` },
      actor: { id: ctx.actor.id, label: ctx.actor.name },
      before: { status: "open" },
      after: {
        status: "closed",
        expectedCash,
        countedCash: input.countedCash,
        cashDifference,
        note,
      },
      request: ctx.request,
    });
    const event = { type: "day.changed", id: open.id } as const;
    ctx.events.add("cashier", event);
    ctx.events.add("floor", event);
    return ok(view);
  });
}

/**
 * A closed day's record (EPIC-04/D7, spec "View a closed day"): its totals
 * by method, the cash count, the difference and the note, read-only.
 * `settings.day.close`. An open day has no record yet (`not_found`).
 */
export async function getClosedDay(
  ctx: Ctx,
  id: string,
): Promise<Result<ClosedDayView, DomainError>> {
  ctx.access.assert(ctx.actor, CLOSE);
  if (!isUuid(id)) return err(DAY_NOT_FOUND);
  if (!(await isClosedDay(ctx.db, id))) return err(DAY_NOT_FOUND);
  return ok(await closedDayView(ctx.db, id));
}

/**
 * `GET /days` (EPIC-04/D7, amendment): the closed days, newest first, 50 a
 * page, each with its cash count; `getClosedDay` has the rest. A cursor this
 * list did not give is `validation` on `cursor`. `settings.day.close`.
 */
export async function listClosedDays(
  ctx: Ctx,
  query: ClosedDayListQuery,
): Promise<Result<ClosedDayList, DomainError>> {
  ctx.access.assert(ctx.actor, CLOSE);
  const before = query.cursor === undefined ? undefined : decodeClosedDayCursor(query.cursor);
  if (before === null) return err(BAD_CURSOR);

  const rows = await closedDayPage(ctx.db, { before, take: CLOSED_DAYS_PAGE_SIZE + 1 });
  const page = rows.slice(0, CLOSED_DAYS_PAGE_SIZE);
  const last = page.at(-1);
  return ok({
    days: page.map((day) => ({
      id: day.id,
      number: day.number,
      businessDate: day.businessDate.toISOString().slice(0, 10),
      closedAt: day.closedAt!.toISOString(),
      closedBy: day.closedBy!,
      expectedCash: day.expectedCash!,
      countedCash: day.countedCash!,
      cashDifference: day.cashDifference!,
    })),
    nextCursor:
      rows.length > CLOSED_DAYS_PAGE_SIZE && last ? encodeClosedDayCursor(last.number) : null,
  });
}

async function closedDayView(db: Db | Tx, id: string): Promise<ClosedDayView> {
  const day = await readClosedDay(db, id);
  return {
    day: dayView(day),
    closedAt: day.closedAt!.toISOString(),
    closedBy: day.closedBy!,
    totals: inMethodOrder(day.methodTotals),
    expectedCash: day.expectedCash!,
    countedCash: day.countedCash!,
    cashDifference: day.cashDifference!,
    note: day.closeNote,
  };
}
