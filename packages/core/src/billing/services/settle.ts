import type { Tx } from "@waldo/db";
import {
  decideSettlement,
  isPaymentProviderError,
  timedOutResult,
  type PaymentResult,
  type SettlementState,
} from "@waldo/payments";
import type { ChargeView } from "@waldo/contracts";
import { etb, newId, santim } from "@waldo/shared";
import { lockFolioToSettle, postFolioPayment } from "../../inn";
import { billLabel } from "../../service";
import { openDayOf } from "../../settings";
import { notifier } from "../../staff";
import { withTx } from "../../transaction";
import { lockBill, readBillLabel } from "../repositories/bills";
import {
  cancelOtherPending,
  cancelOtherPendingOnFolio,
  endPendingCharge,
  findCharge,
  lockCharge,
  markSucceeded,
  type ChargeRow,
} from "../repositories/charges";
import { insertSettleMarker, markEventsProcessed } from "../repositories/gateway-events";
import { billOfPart, readPartToSettle } from "../repositories/parts";
import { insertFolioPayment, insertOverpayment } from "../repositories/payments";
import { holdersOf } from "../repositories/users";
import {
  chargeChanged,
  chargeView,
  endedStatus,
  FAILURE_OF,
  providerOf,
  refOf,
  type GatewayCtx,
  type Verified,
} from "./gateway";
import { payPart } from "./payments";
import { billChanged, TAKE_ANY } from "./shared";

/** Front desk's folio permission (EPIC-06/D22): who may act on a folio charge. */
export const MANAGE_FOLIOS = "inn.folio.manage";

/** What one settlement attempt did (EPIC-04/D8, D9). */
export type SettleOutcome =
  /** The part is paid by the charge. */
  | "settled"
  /** A late success on a part paid another way, replaced, or on a closed bill (D9). */
  | "overpayment"
  | "already_settled"
  /** The provider has no final answer yet. */
  | "pending"
  | "declined"
  | "failed"
  | "expired"
  /** The result did not match the charge (amount, currency, reference); nothing changed. */
  | "refused"
  /** A verified success while no business day is open: kept for the sweep (D9). */
  | "day_not_open"
  /** The provider could not be asked; nothing changed. */
  | "unavailable"
  | "not_found";

export interface Settlement {
  outcome: SettleOutcome;
  /** Why it was refused. */
  reason?: string;
}

const STATE_OF: Record<ChargeRow["status"], SettlementState> = {
  pending: "open",
  succeeded: "settled",
  declined: "ended",
  failed: "ended",
  expired: "ended",
  cancelled: "ended",
};

const METHOD_TEXT: Record<ChargeRow["method"], string> = {
  cash: "cash",
  card: "card",
  telebirr: "Telebirr",
  cbe_birr: "CBE Birr",
  mpesa: "M-Pesa",
  room: "room charge",
};

/**
 * The only way to a gateway `Payment` (EPIC-04/D8), from a result the
 * server verified with the provider itself: the webhook, the sheet's
 * polling and the `charges-sweep` job all end here. In one transaction it
 * locks the charge, then its part's bill, and applies `@waldo/payments`'
 * settlement rules:
 *
 * - a success for this reference, in ETB, for exactly the amount (or that
 *   plus the provider's fee) settles. On a part still due of an open bill it
 *   pays the part as any payment does (`payPart`), whatever state the charge
 *   was in; otherwise (the part paid, replaced, or the bill closed) it is an
 *   overpayment, and everyone holding `billing.payment.take-any` is alerted
 *   (D9). With no open business day it waits for the sweep.
 * - a folio charge's success (EPIC-06/D17) locks the folio after the charge:
 *   while it is open and the amount is at most its balance, the `Payment`
 *   and its `payment` line; otherwise an overpayment with no line, so the
 *   balance never goes below zero, and every holder of `inn.folio.manage`
 *   is alerted. The `inn` flag does not stop it (D22).
 * - a failure ends a pending charge as declined, failed or expired;
 * - anything else changes nothing.
 *
 * A charge settled once is never settled again (`Payment.chargeId` is
 * unique too), so a replay or two paths at once record one payment.
 */
/** A charge's view: a folio charge's carries its `folioId` (EPIC-06/D17). */
export function viewOfCharge(row: ChargeRow): ChargeView {
  return row.folioId === null ? chargeView(row) : { ...chargeView(row), folioId: row.folioId };
}

/**
 * `charge.changed` for a part's charge as EPIC-04/D14 says; for a folio
 * charge (EPIC-06/D23) on `frontdesk` and the requester's own topic with the
 * charge, and `folio.changed` on `frontdesk`.
 */
export function announceCharge(ctx: Pick<GatewayCtx, "events">, row: ChargeRow): void {
  if (row.folioId === null) {
    chargeChanged(ctx, row);
    return;
  }
  ctx.events.add("frontdesk", { type: "charge.changed", id: row.id });
  ctx.events.add(`user:${row.requestedById}`, {
    type: "charge.changed",
    id: row.id,
    charge: viewOfCharge(row),
  });
  ctx.events.add("frontdesk", { type: "folio.changed", id: row.folioId });
}

export async function settleCharge(
  ctx: GatewayCtx,
  chargeId: string,
  verified: PaymentResult,
): Promise<Settlement> {
  const notices = notifier(ctx);
  const settlement = await withTx(ctx.db, async (tx): Promise<Settlement> => {
    await lockCharge(tx, chargeId);
    const charge = await findCharge(tx, chargeId);
    if (!charge || (charge.billPartId === null && charge.folioId === null)) {
      return { outcome: "not_found" };
    }
    const decision = decideSettlement(
      {
        provider: charge.provider,
        reference: charge.txRef,
        amountMinor: charge.amount,
        currency: "ETB",
        state: STATE_OF[charge.status],
      },
      verified,
    );
    const now = ctx.clock.now();

    switch (decision.kind) {
      case "refuse":
        return decision.reason === "already_settled"
          ? { outcome: "already_settled" }
          : { outcome: "refused", reason: decision.reason };
      case "wait":
        return { outcome: "pending" };
      case "record_unpaid": {
        const status = endedStatus(decision.reason);
        const ended = await endPendingCharge(tx, chargeId, {
          status,
          failureReason: FAILURE_OF[decision.reason],
          lastCheckedAt: now,
        });
        if (!ended.ok) return { outcome: "pending" };
        announceCharge(ctx, ended.value);
        if (charge.billPartId) await announceBillOf(ctx, tx, charge.billPartId);
        return { outcome: status };
      }
      case "settle":
        break;
    }
    if (verified.status !== "succeeded") return { outcome: "refused", reason: "not_a_success" };

    if (charge.folioId !== null) {
      return settleOnFolio(ctx, tx, notices, { ...charge, folioId: charge.folioId }, verified, now);
    }
    if (charge.billPartId === null) return { outcome: "not_found" };

    const part = await readPartToSettle(tx, charge.billPartId);
    const bill = await lockBill(tx, part.billId);
    if (!bill) return { outcome: "not_found" };
    const day = await openDayOf(tx);
    if (!day) {
      // D9: a late success between a close and the next open. The marker
      // event keeps the charge on the sweep's list until a day is open.
      await insertSettleMarker(tx, charge, verified.providerReference, now);
      return { outcome: "day_not_open" };
    }

    const reference = verified.providerReference ?? charge.providerRef ?? charge.txRef;
    const paysPart =
      part.status === "due" &&
      bill.status === "open" &&
      charge.amount - charge.tip === part.amountDue;
    let outcome: SettleOutcome;
    if (paysPart) {
      const paid = await payPart(ctx, tx, part.id, {
        method: charge.method,
        entry: "gateway",
        tip: charge.tip,
        reference,
        manualReason: null,
        chargeId: charge.id,
        takenById: charge.requestedById,
      });
      // Checked above under the same locks: a refusal here is a bug.
      if (!paid.ok) throw new Error(`settleCharge: ${paid.error.message}`);
      // A late success (D9) can pay a part whose retry still waits: that one
      // ends here, and the sweep still verifies it while it may be paid.
      const retries = await cancelOtherPending(tx, part.id, charge.id, now);
      for (const retry of retries) chargeChanged(ctx, retry);
      outcome = "settled";
    } else {
      const amount = charge.amount - charge.tip;
      await insertOverpayment(tx, {
        id: newId(),
        billPartId: part.id,
        method: charge.method,
        amount,
        tip: charge.tip,
        reference,
        chargeId: charge.id,
        takenById: charge.requestedById,
        businessDayId: day.id,
        at: now,
      });
      const shown = await readBillLabel(tx, part.billId);
      const label = billLabel(shown) || `Bill ${shown.number}`;
      for (const holder of await holdersOf(tx, TAKE_ANY)) {
        await notices.notify(tx, {
          recipientId: holder.id,
          kind: "overpayment",
          title: `${label}: paid twice, ${etb(santim(charge.amount))} by ${METHOD_TEXT[charge.method]}`,
          body: `Part ${part.index} was already paid or closed another way. Return the money to the guest; admin reviews it (reference ${reference}).`,
          href: `/floor/bills/${shown.id}`,
          entityType: "charge",
          entityId: charge.id,
        });
      }
      billChanged(ctx, part.billId);
      outcome = "overpayment";
    }

    const settled = await markSucceeded(tx, charge.id, {
      providerRef: verified.providerReference ?? charge.providerRef,
      settledAt: verified.settledAt,
      lastCheckedAt: now,
    });
    await markEventsProcessed(tx, charge.id, now, { clearError: true });
    chargeChanged(ctx, settled);
    return { outcome };
  });
  await notices.cleared();
  return settlement;
}

/**
 * A folio charge's verified success (EPIC-06/D17), under the charge's lock:
 * the folio's lock, then the open day (none: the sweep's marker, as D9),
 * then the payment, with its line while the folio takes it, or as an
 * overpayment with no line, which notifies front desk.
 */
async function settleOnFolio(
  ctx: GatewayCtx,
  tx: Tx,
  notices: ReturnType<typeof notifier>,
  charge: ChargeRow & { folioId: string },
  verified: Extract<PaymentResult, { status: "succeeded" }>,
  now: Date,
): Promise<Settlement> {
  const folio = await lockFolioToSettle(tx, charge.folioId);
  if (!folio) return { outcome: "not_found" };
  const day = await openDayOf(tx);
  if (!day) {
    await insertSettleMarker(tx, charge, verified.providerReference, now);
    return { outcome: "day_not_open" };
  }

  const reference = verified.providerReference ?? charge.providerRef ?? charge.txRef;
  const pays = folio.open && charge.amount <= folio.balance;
  const paymentId = newId();
  await insertFolioPayment(tx, {
    id: paymentId,
    folioId: charge.folioId,
    method: charge.method,
    entry: "gateway",
    amount: charge.amount,
    reference,
    manualReason: null,
    chargeId: charge.id,
    isOverpayment: !pays,
    takenById: charge.requestedById,
    businessDayId: day.id,
    at: now,
  });
  if (pays) {
    await postFolioPayment(ctx, tx, {
      folioId: charge.folioId,
      paymentId,
      amount: charge.amount,
      method: charge.method,
      postedById: charge.requestedById,
      businessDayId: day.id,
      at: now,
    });
    // A retry still waiting that would now ask more than is due ends here.
    const left = folio.balance - charge.amount;
    const retries = await cancelOtherPendingOnFolio(tx, charge.folioId, charge.id, left, now);
    for (const retry of retries) announceCharge(ctx, retry);
  } else {
    for (const holder of await holdersOf(tx, MANAGE_FOLIOS)) {
      await notices.notify(tx, {
        recipientId: holder.id,
        kind: "overpayment",
        title: `${folio.label}: overpaid, ${etb(santim(charge.amount))} by ${METHOD_TEXT[charge.method]}`,
        body: `The folio was already paid or closed. Return the money to the guest; admin reviews it (reference ${reference}).`,
        href: `/bookings/${folio.bookingId}`,
        entityType: "charge",
        entityId: charge.id,
      });
    }
  }

  const settled = await markSucceeded(tx, charge.id, {
    providerRef: verified.providerReference ?? charge.providerRef,
    settledAt: verified.settledAt,
    lastCheckedAt: now,
  });
  await markEventsProcessed(tx, charge.id, now, { clearError: true });
  announceCharge(ctx, settled);
  return { outcome: pays ? "settled" : "overpayment" };
}

async function announceBillOf(ctx: GatewayCtx, tx: Tx, partId: string): Promise<void> {
  const part = await billOfPart(tx, partId);
  if (part) billChanged(ctx, part.billId);
}

/** Asks the charge's own provider how it stands (D8: never the device's word). */
export async function verifyCharge(ctx: GatewayCtx, row: ChargeRow): Promise<Verified> {
  const provider = providerOf(ctx.payments, row.provider);
  if (!provider) return { ok: false, reason: "no_provider" };
  try {
    return { ok: true, result: await provider.verify(refOf(row)) };
  } catch (error) {
    if (isPaymentProviderError(error)) {
      if (error.code === "not_found") return { ok: false, reason: "not_found" };
      if (error.code === "provider_unavailable") return { ok: false, reason: "unavailable" };
    }
    throw error;
  }
}

/**
 * Verifies one charge with its provider and settles what it answers (D8):
 * the sheet's polling, the webhook (after its event is stored) and the
 * sweep call it. A pending charge past `expiresAt` is closed at the
 * provider when the adapter can (a success found while closing settles)
 * and moves to `expired`. Once the provider gave an answer, the charge's
 * stored events count as processed.
 */
export async function refreshCharge(ctx: GatewayCtx, chargeId: string): Promise<Settlement> {
  const row = await findCharge(ctx.db, chargeId);
  if (!row) return { outcome: "not_found" };
  const expired = row.status === "pending" && ctx.clock.now() >= row.expiresAt;
  const verified = await verifyCharge(ctx, row);

  let settlement: Settlement;
  if (verified.ok) {
    settlement = await settleCharge(ctx, row.id, verified.result);
    if (settlement.outcome === "pending" && expired) settlement = await expire(ctx, row);
  } else if (verified.reason === "not_found" && expired) {
    // The provider never took it: nothing can be paid any more.
    settlement = await expire(ctx, row);
  } else {
    return { outcome: verified.reason === "not_found" ? "not_found" : "unavailable" };
  }

  if (settlement.outcome !== "day_not_open") {
    const now = ctx.clock.now();
    await markEventsProcessed(ctx.db, row.id, now, { clearError: false });
  }
  return settlement;
}

/** Ends a pending charge that ran out of time, closing it at the provider first when it can. */
async function expire(ctx: GatewayCtx, row: ChargeRow): Promise<Settlement> {
  const provider = providerOf(ctx.payments, row.provider);
  if (!provider) return { outcome: "unavailable" };
  if (provider.closeCheckout.supported) {
    try {
      const closed = await provider.closeCheckout.port.close(refOf(row));
      if (closed.outcome === "too_late") return settleCharge(ctx, row.id, closed.result);
    } catch {
      // Best effort: the charge still expires here, and the sweep verifies
      // it again while the provider may take the money (D9).
    }
  }
  return settleCharge(
    ctx,
    row.id,
    timedOutResult({
      provider: provider.id,
      reference: row.txRef,
      providerReference: row.providerRef,
      amountMinor: row.amount,
    }),
  );
}
