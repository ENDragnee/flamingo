import type {
  AdjustmentView,
  BillPartView,
  BillPaymentView,
  PaymentLock,
  PaymentView,
} from "@waldo/contracts";
import { withTx, type Db, type Prisma, type Tx } from "@waldo/db";
import { err, isUuid, newId, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { billLabel } from "../../service";
import { paymentLock } from "../domain/lock";
import { billTotals, type BillTotals } from "../domain/totals";
import { assertTaker, BILL_NOT_FOUND, lockBill, mayTake, NOT_OWNER } from "./shared";

/** Rounds whose lines count on the bill (EPIC-03/D8). */
const COUNTED = ["approved", "served"];
/** Adjustments the bill shows and its totals may use. */
const LIVE_ADJUSTMENTS = ["pending_approval", "applied"] as const;
const LIVE_PARTS = ["due", "paid"] as const;

const person = { select: { id: true, name: true } } as const;

export const PAYMENT_SELECT = {
  id: true,
  method: true,
  entry: true,
  amount: true,
  tip: true,
  reference: true,
  manualReason: true,
  isOverpayment: true,
  at: true,
  takenBy: person,
  reviewedAt: true,
  reviewedBy: person,
} as const satisfies Prisma.PaymentSelect;
type PaymentRow = Prisma.PaymentGetPayload<{ select: typeof PAYMENT_SELECT }>;

export const BILL_PAYMENT_SELECT = {
  id: true,
  number: true,
  kind: true,
  status: true,
  tabName: true,
  ownerId: true,
  version: true,
  table: { select: { label: true } },
  owner: person,
  rounds: {
    select: {
      status: true,
      items: {
        select: { id: true, itemName: true, unitPrice: true, quantity: true },
        orderBy: { id: "asc" },
      },
    },
    orderBy: { seq: "asc" },
  },
  adjustments: {
    where: { status: { in: [...LIVE_ADJUSTMENTS] } },
    select: {
      id: true,
      kind: true,
      value: true,
      amount: true,
      roundItemId: true,
      reason: true,
      status: true,
      requestedAt: true,
      requestedBy: person,
      decidedAt: true,
      decidedBy: person,
    },
    // Ids are UUIDv7: the order they were asked for (EPIC-04/D5).
    orderBy: [{ requestedAt: "asc" }, { id: "asc" }],
  },
  parts: {
    where: { status: { in: [...LIVE_PARTS] } },
    select: {
      id: true,
      index: true,
      mode: true,
      amountDue: true,
      status: true,
      paidAt: true,
      version: true,
      lines: { select: { roundItemId: true, quantity: true }, orderBy: { roundItemId: "asc" } },
      payments: { select: PAYMENT_SELECT, orderBy: { at: "asc" } },
      charges: {
        where: { status: "pending" },
        select: { id: true, method: true, amount: true, expiresAt: true },
      },
    },
    orderBy: { index: "asc" },
  },
} as const satisfies Prisma.BillSelect;
export type BillPaymentRow = Prisma.BillGetPayload<{ select: typeof BILL_PAYMENT_SELECT }>;

/** A bill's lines and adjustments worked out: what the payment rules decide from. */
export interface BillState {
  lock: PaymentLock | null;
  /** The lines counted on the bill. */
  lines: { id: string; itemName: string; unitPrice: number; quantity: number }[];
  /** The applied adjustments, in the order they were asked for. */
  applied: BillPaymentRow["adjustments"];
  totals: BillTotals;
  /** A part is paid or a charge waits: the bill takes no new rounds and no new split (D2, D3). */
  paying: boolean;
}

export function billState(bill: BillPaymentRow): BillState {
  const lines = bill.rounds
    .filter((round) => COUNTED.includes(round.status))
    .flatMap((round) => round.items);
  const applied = bill.adjustments.filter((adjustment) => adjustment.status === "applied");
  const totals = billTotals(lines, applied);
  const lock = bill.status === "open" ? paymentLock(bill.rounds, bill.adjustments) : "closed";
  const paying = bill.parts.some((part) => part.status === "paid" || part.charges.length > 0);
  return { lock, lines, applied, totals, paying };
}

export function paymentView(row: PaymentRow): PaymentView {
  return {
    id: row.id,
    method: row.method,
    entry: row.entry,
    amount: row.amount,
    tip: row.tip,
    reference: row.reference,
    manualReason: row.manualReason,
    isOverpayment: row.isOverpayment,
    takenBy: row.takenBy,
    at: row.at.toISOString(),
    reviewedBy: row.reviewedBy,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
  };
}

function partView(part: BillPaymentRow["parts"][number]): BillPartView {
  const [charge] = part.charges;
  return {
    id: part.id,
    index: part.index,
    mode: part.mode,
    amountDue: part.amountDue,
    // Only live parts are read.
    status: part.status === "paid" ? "paid" : "due",
    paidAt: part.paidAt?.toISOString() ?? null,
    lines: part.lines,
    payments: part.payments.map(paymentView),
    pendingCharge: charge
      ? {
          id: charge.id,
          method: charge.method,
          amount: charge.amount,
          expiresAt: charge.expiresAt.toISOString(),
        }
      : null,
    version: part.version,
  };
}

/** `GET /bills/{id}/payment`: what the bill owes and how it is being paid. */
export function billPaymentView(bill: BillPaymentRow): BillPaymentView {
  const { lock, totals } = billState(bill);
  const adjustments: AdjustmentView[] = bill.adjustments.map((adjustment) => ({
    id: adjustment.id,
    kind: adjustment.kind,
    value: adjustment.value,
    amount: adjustment.status === "applied" ? (totals.amounts.get(adjustment.id) ?? 0) : 0,
    roundItemId: adjustment.roundItemId,
    reason: adjustment.reason,
    status: adjustment.status,
    requestedBy: adjustment.requestedBy,
    requestedAt: adjustment.requestedAt.toISOString(),
    decidedBy: adjustment.decidedBy,
    decidedAt: adjustment.decidedAt?.toISOString() ?? null,
  }));
  const payments = bill.parts.flatMap((part) =>
    part.payments.filter((payment) => !payment.isOverpayment),
  );
  const paid = payments.reduce((sum, payment) => sum + payment.amount, 0);
  const tips = payments.reduce((sum, payment) => sum + payment.tip, 0);
  const due =
    bill.status !== "open"
      ? 0
      : bill.parts.length === 0
        ? totals.total
        : bill.parts
            .filter((part) => part.status === "due")
            .reduce((sum, part) => sum + part.amountDue, 0);
  return {
    bill: {
      id: bill.id,
      number: bill.number,
      kind: bill.kind,
      label: billLabel(bill),
      status: bill.status,
      owner: bill.owner,
    },
    lock,
    subtotal: totals.subtotal,
    adjustments,
    discountTotal: totals.discountTotal,
    total: totals.total,
    paid,
    due,
    tips,
    parts: bill.parts.map(partView),
    version: bill.version,
  };
}

export async function readBillPayment(db: Db | Tx, id: string): Promise<BillPaymentRow> {
  return db.bill.findUniqueOrThrow({ where: { id }, select: BILL_PAYMENT_SELECT });
}

export interface NewPart {
  mode: "whole" | "even" | "by_item";
  amountDue: number;
  /** For a by-item split: each line's units in this part. */
  lines?: { roundItemId: string; quantity: number }[];
}

/**
 * Makes the bill's parts (EPIC-04/D3), under the bill's lock: the live due
 * parts move to `replaced` (a failed charge may still point at one), the new
 * set takes indexes 1 to n, and each applied adjustment's computed amount
 * is written back, so a paid bill keeps the amounts it was paid at.
 */
export async function makeParts(
  tx: Tx,
  billId: string,
  parts: readonly NewPart[],
  state: Pick<BillState, "applied" | "totals">,
): Promise<void> {
  await replaceParts(tx, billId);
  for (const [i, part] of parts.entries()) {
    await tx.billPart.create({
      data: {
        id: newId(),
        billId,
        index: i + 1,
        mode: part.mode,
        amountDue: part.amountDue,
        ...(part.lines && { lines: { create: part.lines } }),
      },
    });
  }
  for (const adjustment of state.applied) {
    const amount = state.totals.amounts.get(adjustment.id) ?? 0;
    if (amount !== adjustment.amount) {
      await tx.adjustment.update({ where: { id: adjustment.id }, data: { amount } });
    }
  }
}

/**
 * Drops the bill's parts back to none (EPIC-04/D2, D3): its live parts move
 * to `replaced`. Only while none is paid; the callers check that.
 */
export async function replaceParts(tx: Tx, billId: string): Promise<number> {
  const { count } = await tx.billPart.updateMany({
    where: { billId, status: "due" },
    data: { status: "replaced", version: { increment: 1 } },
  });
  return count;
}

/**
 * The bill's payment view for whoever may take payment on it (EPIC-04/D1).
 * Asking for it is asking for payment (D3): an open, unlocked bill with no
 * parts gets one `whole` part holding its total, made under the bill's lock.
 */
export async function getBillPayment(
  ctx: Ctx,
  billId: string,
): Promise<Result<BillPaymentView, DomainError>> {
  const taker = assertTaker(ctx);
  if (!isUuid(billId)) return err(BILL_NOT_FOUND);

  const found = await ctx.db.bill.findUnique({
    where: { id: billId },
    select: BILL_PAYMENT_SELECT,
  });
  if (!found) return err(BILL_NOT_FOUND);
  if (!mayTake(ctx, taker, found)) return err(NOT_OWNER);
  if (found.parts.length > 0 || billState(found).lock !== null) {
    return ok(billPaymentView(found));
  }

  return withTx(ctx.db, async (tx): Promise<Result<BillPaymentView, DomainError>> => {
    await lockBill(tx, billId);
    const bill = await readBillPayment(tx, billId);
    const state = billState(bill);
    if (bill.parts.length > 0 || state.lock !== null) return ok(billPaymentView(bill));
    await makeParts(tx, billId, [{ mode: "whole", amountDue: state.totals.total }], state);
    return ok(billPaymentView(await readBillPayment(tx, billId)));
  });
}
