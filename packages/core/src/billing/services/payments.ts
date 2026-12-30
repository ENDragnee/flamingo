import type { BillPaymentView, PaymentEntry, PaymentMethod, RecordPayment } from "@waldo/contracts";
import { userTopic } from "@waldo/contracts";
import type { Tx } from "@waldo/db";
import { err, isUuid, newId, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { endWithBill } from "../../lounge";
import { billLabel, closeBill } from "../../service";
import { openDayOf } from "../../settings";
import { withTx } from "../../transaction";
import { lockBill, readBillPayment } from "../repositories/bills";
import { billOfPart, countDueParts, markPartPaid, readAmountDue } from "../repositories/parts";
import { insertPayment } from "../repositories/payments";
import { cardProviderSet, type ChargeCtx } from "./gateway";
import { billPaymentView, billState } from "./payment-view";
import {
  assertTaker,
  billChanged,
  CHARGE_PENDING,
  locked,
  mayTake,
  NOT_OWNER,
  PART_NOT_FOUND,
  PART_PAID,
} from "./shared";

const DAY_NOT_OPEN: DomainError = {
  code: "conflict",
  message: "The day has not been opened yet. Ask the cashier.",
  details: { reason: "day_not_open" },
};
const CARD_REASON_NEEDED: DomainError = {
  code: "validation",
  message: "Some fields are not valid",
  fields: [
    {
      field: "reason",
      messages: ["Card is charged through the provider. Say why it is typed in instead"],
    },
  ],
};
const NOTHING_TO_TIP: DomainError = {
  code: "validation",
  message: "Some fields are not valid",
  fields: [{ field: "tip", messages: ["This part has nothing to pay, so it takes no tip"] }],
};

/** How a part is paid: everything a `Payment` records but its amount, which is the part's. */
export interface PartPayment {
  method: PaymentMethod;
  entry: PaymentEntry;
  /** Santim, credited to the bill's owner (EPIC-04/D4). */
  tip: number;
  /** The POS approval code, the provider's reference, or the typed reference. */
  reference: string | null;
  /**
   * For `entry = manual`, and a card typed in while a provider is set for
   * Card (DEC-0043): why it was typed in (D10).
   */
  manualReason: string | null;
  /** For `entry = gateway`: the charge it settles (D8). */
  chargeId?: string | null;
  /** Who took it; the bill's owner never changes (D1). */
  takenById: string;
}

/** What `payPart` did. */
export interface PaidPart {
  billId: string;
  /** `null` for a part of 0 santim, which is paid with no payment row. */
  paymentId: string | null;
  /** The last due part was paid: the bill is `paid` and its table free (D4). */
  billClosed: boolean;
}

/**
 * Pays one due part with one payment of exactly its `amountDue` plus the
 * tip (EPIC-04/D4), inside the caller's transaction: it takes the bill's
 * row lock, refuses on a closed business day (`day_not_open`), moves the
 * part `due → paid` (zero rows: `record_changed`), inserts the `Payment` on
 * the open day, and, when no due part is left, moves the bill `open → paid`
 * with `closedAt`, which frees its table, and completes the reservation
 * seated on it (`lounge.endWithBill`, EPIC-05/D9). Adds `bill.changed` on
 * `floor` and `cashier`, and on the owner's own topic when the bill closed.
 *
 * It checks no permission, row rule or payment lock: `recordPayment` does
 * for what staff type in, and `settleCharge` decides from a verified charge
 * (D8, D9). A part of 0 santim (everything on it comped) is paid without a
 * payment row, since a payment is never 0 (`payment_amounts`).
 */
export async function payPart(
  ctx: Pick<Ctx, "clock" | "events">,
  tx: Tx,
  partId: string,
  payment: PartPayment,
): Promise<Result<PaidPart, DomainError>> {
  const found = await billOfPart(tx, partId);
  if (!found) return err(PART_NOT_FOUND);
  const { billId } = found;
  const bill = await lockBill(tx, billId);
  if (!bill) return err(PART_NOT_FOUND);
  if (bill.status !== "open") return err(locked("closed"));
  const day = await openDayOf(tx);
  if (!day) return err(DAY_NOT_OPEN);

  const part = await readAmountDue(tx, partId);
  if (part.amountDue === 0 && payment.tip > 0) return err(NOTHING_TO_TIP);

  const now = ctx.clock.now();
  const paid = await markPartPaid(tx, partId, now);
  if (!paid.ok) return err(PART_PAID);

  let paymentId: string | null = null;
  if (part.amountDue > 0) {
    paymentId = newId();
    await insertPayment(tx, {
      id: paymentId,
      billPartId: partId,
      method: payment.method,
      entry: payment.entry,
      amount: part.amountDue,
      tip: payment.tip,
      reference: payment.reference,
      manualReason: payment.manualReason,
      chargeId: payment.chargeId ?? null,
      takenById: payment.takenById,
      businessDayId: day.id,
      at: now,
    });
  }

  const left = await countDueParts(tx, billId);
  let billClosed = false;
  if (left === 0) {
    billClosed = await closeBill(ctx, tx, billId);
    // A reservation seated on the bill is completed with it (EPIC-05/D9).
    if (billClosed) await endWithBill(ctx, tx, billId);
  }
  billChanged(ctx, billId);
  // A bartender does not hear `floor`, and their tab's screen shows it is paid.
  if (billClosed) ctx.events.add(userTopic(bill.ownerId), { type: "bill.changed", id: billId });
  return ok({ billId, paymentId, billClosed });
}

/**
 * Records a payment staff type in (EPIC-04/D4, D10): cash at the counter,
 * card with the POS approval reference, or a manual entry with a reference
 * and a reason. The taker is the bill's owner holding
 * `billing.payment.take`, or anyone holding `billing.payment.take-any`
 * (D1). Under the bill's row lock the payment lock is checked (D2) and a
 * part with a charge waiting is refused (`charge_pending`); then `payPart`.
 * A manual payment is audited as `payment.manual`; routine ones are not.
 *
 * A card typed in with the POS reference while admin has set a provider
 * for Card (DEC-0043) follows the manual fallback's review rules: it needs
 * a reason (`validation` on `reason`), is listed for review and audited as
 * `payment.manual`, and stays `entry = pos`. With no provider for Card it
 * is recorded as before; a reason given anyway is kept and listed too.
 */
export async function recordPayment(
  ctx: ChargeCtx,
  partId: string,
  input: RecordPayment,
): Promise<Result<BillPaymentView, DomainError>> {
  const taker = assertTaker(ctx);
  if (!isUuid(partId)) return err(PART_NOT_FOUND);

  return withTx(ctx.db, async (tx): Promise<Result<BillPaymentView, DomainError>> => {
    const found = await billOfPart(tx, partId);
    if (!found) return err(PART_NOT_FOUND);
    const owner = await lockBill(tx, found.billId);
    if (!owner) return err(PART_NOT_FOUND);
    if (!mayTake(ctx, taker, owner)) return err(NOT_OWNER);

    const bill = await readBillPayment(tx, found.billId);
    const { lock } = billState(bill);
    if (lock !== null) return err(locked(lock));
    const part = bill.parts.find((candidate) => candidate.id === partId);
    if (!part || part.status !== "due") return err(PART_PAID);
    if (part.charges.length > 0) return err(CHARGE_PENDING);

    const reason = input.entry === "counter" ? null : (input.reason ?? null);
    if (input.entry === "pos" && reason === null && (await cardProviderSet(tx, ctx.payments))) {
      return err(CARD_REASON_NEEDED);
    }
    const payment: PartPayment = {
      method: input.method,
      entry: input.entry,
      tip: input.tip ?? 0,
      reference: input.entry === "counter" ? null : input.reference,
      manualReason: reason,
      takenById: ctx.actor.id,
    };
    const paid = await payPart(ctx, tx, partId, payment);
    if (!paid.ok) return paid;

    if (input.entry !== "counter" && reason !== null && paid.value.paymentId !== null) {
      await ctx.audit.inTransaction(tx, {
        action: "payment.manual",
        target: {
          type: "payment",
          id: paid.value.paymentId,
          label: `${billLabel(bill)} part ${part.index}`,
        },
        actor: { id: ctx.actor.id, label: ctx.actor.name },
        before: null,
        after: {
          billId: bill.id,
          method: input.method,
          amount: part.amountDue,
          tip: payment.tip,
          entry: input.entry,
          reference: input.reference,
          reason,
        },
        request: ctx.request,
      });
    }
    return ok(billPaymentView(await readBillPayment(tx, found.billId)));
  });
}
