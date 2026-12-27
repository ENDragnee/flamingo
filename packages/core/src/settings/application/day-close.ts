import type {
  ClosedDayView,
  CloseDay,
  DayClosePreview,
  DayMethodTotalView,
  OpenBillBlockingClose,
} from "@waldo/contracts";
import { conditionalUpdate, RECORD_CHANGED, withTx, type Db, type Tx } from "@waldo/db";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { DAY_SELECT, dayView } from "./business-day";

const CLOSE = "settings.day.close";

const DAY_NOT_OPEN: DomainError = {
  code: "conflict",
  message: "No business day is open",
  details: { reason: "day_not_open" },
};
const DAY_NOT_FOUND: DomainError = { code: "not_found", message: "No such closed day" };
/** Rounds whose lines count on a bill (EPIC-03/D8). */
const COUNTED = ["approved", "served"] as const;

/** One method's takings, in the order the methods are declared. */
const METHOD_ORDER = ["cash", "card", "telebirr", "cbe_birr", "mpesa", "room"] as const;

/**
 * The day's takings by method (EPIC-04/D7): every payment on the day, on
 * bill parts and folios alike, overpayments left out (ARCH-009 §6). A
 * method appears once it took money.
 */
async function methodTotals(db: Db | Tx, dayId: string): Promise<DayMethodTotalView[]> {
  const payments = await db.payment.findMany({
    where: { businessDayId: dayId, isOverpayment: false },
    select: { method: true, amount: true, tip: true },
  });
  const totals = new Map<string, DayMethodTotalView>();
  for (const payment of payments) {
    const total = totals.get(payment.method) ?? {
      method: payment.method,
      amount: 0,
      tips: 0,
      count: 0,
    };
    total.amount += payment.amount;
    total.tips += payment.tip;
    total.count += 1;
    totals.set(payment.method, total);
  }
  return METHOD_ORDER.flatMap((method) => totals.get(method) ?? []);
}

/** Expected cash (ARCH-009 §6): the float plus the day's cash payments and their tips. */
function expectedCashOf(openingFloat: number, totals: readonly DayMethodTotalView[]): number {
  const cash = totals.find((total) => total.method === "cash");
  return openingFloat + (cash ? cash.amount + cash.tips : 0);
}

/**
 * Every open bill and tab, whatever its day, each with its label, owner and
 * total (spec "Tab still open"). The total is the approved and served
 * lines less the applied adjustments' amounts as last worked out.
 */
async function openBills(db: Db | Tx): Promise<OpenBillBlockingClose[]> {
  const bills = await db.bill.findMany({
    where: { status: "open" },
    select: {
      id: true,
      number: true,
      kind: true,
      tabName: true,
      table: { select: { label: true } },
      owner: { select: { id: true, name: true } },
      rounds: {
        where: { status: { in: [...COUNTED] } },
        select: { items: { select: { unitPrice: true, quantity: true } } },
      },
      adjustments: { where: { status: "applied" }, select: { amount: true } },
    },
    orderBy: { number: "asc" },
  });
  return bills.map((bill) => {
    const subtotal = bill.rounds
      .flatMap((round) => round.items)
      .reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
    const off = bill.adjustments.reduce((sum, adjustment) => sum + adjustment.amount, 0);
    return {
      id: bill.id,
      number: bill.number,
      kind: bill.kind,
      label: bill.table?.label ?? bill.tabName ?? "",
      owner: bill.owner,
      total: Math.max(0, subtotal - off),
    };
  });
}

/**
 * What closing the open day would record (EPIC-04/D7): the open bills and
 * tabs that keep it open, the totals by method, and expected cash.
 * `settings.day.close`.
 */
export async function dayClosePreview(ctx: Ctx): Promise<Result<DayClosePreview, DomainError>> {
  ctx.access.assert(ctx.actor, CLOSE);
  const day = await ctx.db.businessDay.findFirst({
    where: { status: "open" },
    select: DAY_SELECT,
  });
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
    const open = await tx.businessDay.findFirst({
      where: { status: "open" },
      select: { id: true },
    });
    if (!open) return err(DAY_NOT_OPEN);
    const [row] = await tx.$queryRaw<{ status: string; openingFloat: number }[]>`
      SELECT status::text AS status, "openingFloat" FROM "BusinessDay"
      WHERE id = ${open.id}::uuid FOR UPDATE`;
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

    for (const total of totals) {
      await tx.dayMethodTotal.create({
        data: {
          businessDayId: open.id,
          method: total.method,
          amount: total.amount,
          tips: total.tips,
          count: total.count,
        },
      });
    }
    const closed = await conditionalUpdate(tx.businessDay, {
      where: { id: open.id, status: "open" },
      data: {
        status: "closed",
        closedAt: ctx.clock.now(),
        closedById: ctx.actor.id,
        expectedCash,
        countedCash: input.countedCash,
        cashDifference,
        closeNote: note,
      },
    });
    if (!closed.ok) return closed;

    const view = await readClosedDay(tx, open.id);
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
  const day = await ctx.db.businessDay.findFirst({
    where: { id, status: "closed" },
    select: { id: true },
  });
  if (!day) return err(DAY_NOT_FOUND);
  return ok(await readClosedDay(ctx.db, id));
}

async function readClosedDay(db: Db | Tx, id: string): Promise<ClosedDayView> {
  const day = await db.businessDay.findUniqueOrThrow({
    where: { id },
    select: {
      ...DAY_SELECT,
      closedAt: true,
      closedBy: { select: { id: true, name: true } },
      expectedCash: true,
      countedCash: true,
      cashDifference: true,
      closeNote: true,
      methodTotals: { select: { method: true, amount: true, tips: true, count: true } },
    },
  });
  const totals = METHOD_ORDER.flatMap(
    (method) => day.methodTotals.find((total) => total.method === method) ?? [],
  );
  return {
    day: dayView(day),
    closedAt: day.closedAt!.toISOString(),
    closedBy: day.closedBy!,
    totals,
    expectedCash: day.expectedCash!,
    countedCash: day.countedCash!,
    cashDifference: day.cashDifference!,
    note: day.closeNote,
  };
}
