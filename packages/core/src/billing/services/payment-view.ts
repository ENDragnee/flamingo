import type {
  AdjustmentView,
  BillPartView,
  BillPaymentView,
  PaymentLock,
  PaymentView,
} from "@waldo/contracts";
import type { Tx } from "@waldo/db";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { billLabel } from "../../service";
import { withTx } from "../../transaction";
import { paymentLock } from "../domain/lock";
import { billTotals, type BillTotals } from "../domain/totals";
import {
  findBillPayment,
  lockBill,
  readBillPayment,
  type BillPaymentRow,
} from "../repositories/bills";
import { setAdjustmentAmount } from "../repositories/adjustments";
import { insertPart, replaceParts } from "../repositories/parts";
import type { PaymentRow } from "../repositories/payments";
import { assertTaker, BILL_NOT_FOUND, mayTake, NOT_OWNER } from "./shared";

/** Rounds whose lines count on the bill (EPIC-03/D8). */
const COUNTED = ["approved", "served"];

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
    await insertPart(tx, { billId, index: i + 1, ...part });
  }
  for (const adjustment of state.applied) {
    const amount = state.totals.amounts.get(adjustment.id) ?? 0;
    if (amount !== adjustment.amount) {
      await setAdjustmentAmount(tx, adjustment.id, amount);
    }
  }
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

  const found = await findBillPayment(ctx.db, billId);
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
