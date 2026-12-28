import type { PaymentFailureReason, PaymentProviderId, PaymentResult } from "../port/types";

/**
 * The one set of settlement rules. The webhook, the polling and the sweep of
 * an app all settle through `decideSettlement` (or `applySettlement`), so
 * they cannot disagree. Pure: the caller verifies with the provider server to
 * server first and hands over its `PaymentResult`; persistence sits behind
 * `SettlementStore`.
 */

/**
 * How the app's own record of the charge stands. `open`: still waiting for
 * the payer. `ended`: the app ended it unpaid (cancelled, expired, failed),
 * but the provider may still take the money, and a verified success then
 * still settles. `settled`: paid; final.
 */
export type SettlementState = "open" | "ended" | "settled";

/** The charge as settlement sees it. */
export interface SettlementSubject {
  readonly provider: string;
  /** Our reference of the charge (`ChargeInput.reference`). */
  readonly reference: string;
  /** What was charged, in minor units. */
  readonly amountMinor: number;
  readonly currency: string;
  readonly state: SettlementState;
}

/**
 * Whether a provider-reported amount pays exactly what was charged. Integer
 * minor units only, with no ×100 tolerance. The provider may report the
 * charged amount itself, or that amount plus a fee it added for the payer
 * (Chapa, depending on who pays its fee), so either `reported` or
 * `reported − fee` must equal the charge exactly.
 */
export function paysExactly(
  chargedMinor: number,
  reportedMinor: number,
  feeMinor: number | null,
): boolean {
  if (!Number.isSafeInteger(chargedMinor) || chargedMinor <= 0) return false;
  if (!Number.isSafeInteger(reportedMinor)) return false;
  if (reportedMinor === chargedMinor) return true;
  return (
    feeMinor !== null &&
    Number.isSafeInteger(feeMinor) &&
    feeMinor > 0 &&
    reportedMinor - feeMinor === chargedMinor
  );
}

export type SettlementRefusal =
  /** The result is about another provider's or another reference's charge. */
  | "wrong_payment"
  /** The charge was settled already. */
  | "already_settled"
  | "amount_mismatch"
  | "currency_mismatch";

export type SettlementDecision =
  | { readonly kind: "settle" }
  | {
      readonly kind: "record_unpaid";
      readonly status: "failed" | "cancelled";
      readonly reason: PaymentFailureReason;
    }
  | { readonly kind: "wait" }
  | { readonly kind: "refuse"; readonly reason: SettlementRefusal };

/**
 * What a verified result allows. Only a verified success for this charge, in
 * its currency, for exactly its amount (or that plus the provider's fee),
 * settles; nothing else ever records a payment. A success settles an `ended`
 * charge too: the payer paid, so it is never lost (how the app records a late
 * success is its own business). A failure is recorded only on an `open`
 * charge; on an ended one it changes nothing.
 */
export function decideSettlement(
  charge: SettlementSubject,
  verified: PaymentResult,
): SettlementDecision {
  if (verified.provider !== charge.provider || verified.reference !== charge.reference) {
    return { kind: "refuse", reason: "wrong_payment" };
  }
  if (charge.state === "settled") return { kind: "refuse", reason: "already_settled" };

  switch (verified.status) {
    case "succeeded":
      if (verified.currency !== charge.currency) {
        return { kind: "refuse", reason: "currency_mismatch" };
      }
      if (!paysExactly(charge.amountMinor, verified.amountMinor, verified.feeMinor)) {
        return { kind: "refuse", reason: "amount_mismatch" };
      }
      return { kind: "settle" };
    case "failed":
    case "cancelled":
      return charge.state === "open"
        ? { kind: "record_unpaid", status: verified.status, reason: verified.reason }
        : { kind: "wait" };
    case "pending":
      return { kind: "wait" };
  }
}

/**
 * The result to settle when an open charge ran out of time. Only for a
 * charge the provider answered about with no final status (still pending);
 * never when the provider could not be reached. A later verified success
 * still settles the charge.
 */
export function timedOutResult(charge: {
  readonly provider: PaymentProviderId;
  readonly reference: string;
  readonly providerReference: string | null;
  readonly amountMinor: number;
}): PaymentResult {
  return {
    provider: charge.provider,
    reference: charge.reference,
    providerReference: charge.providerReference,
    currency: "ETB",
    method: null,
    status: "failed",
    amountMinor: charge.amountMinor,
    reason: "timed_out",
    message: null,
  };
}

/** What `SettlementStore.settle` records, beside moving the state. */
export interface SettlementRecord {
  readonly providerReference: string | null;
  readonly settledAt: Date;
  /** The amount and fee the provider reported, kept for reconciliation. */
  readonly reportedAmountMinor: number;
  readonly feeMinor: number | null;
  /** How the payer paid, as the provider reported it. */
  readonly method: string | null;
}

export interface UnpaidRecord {
  readonly status: "failed" | "cancelled";
  readonly providerReference: string | null;
  readonly reason: PaymentFailureReason;
}

/** Persistence for settlement; each app implements it over its own database. */
export interface SettlementStore {
  /**
   * Settles the charge and records the payment, atomically. Only a charge
   * that is not settled yet moves; `false` when it already was.
   */
  settle(charge: SettlementSubject, record: SettlementRecord): Promise<boolean>;
  /** Records a failure on an open charge; `false` when it was no longer open. */
  recordUnpaid(charge: SettlementSubject, record: UnpaidRecord): Promise<boolean>;
}

/** What one settlement attempt did. */
export type SettlementOutcome =
  | "settled"
  | "already_settled"
  | "pending"
  | "failed"
  | "cancelled"
  | "refused";

export interface SettlementReport {
  readonly outcome: SettlementOutcome;
  readonly decision: SettlementDecision;
}

/** Decides and applies one verified result. */
export async function applySettlement(
  store: SettlementStore,
  charge: SettlementSubject,
  verified: PaymentResult,
): Promise<SettlementReport> {
  const decision = decideSettlement(charge, verified);
  switch (decision.kind) {
    case "settle": {
      if (verified.status !== "succeeded") return { outcome: "refused", decision };
      const settled = await store.settle(charge, {
        providerReference: verified.providerReference,
        settledAt: verified.settledAt,
        reportedAmountMinor: verified.amountMinor,
        feeMinor: verified.feeMinor,
        method: verified.method,
      });
      return { outcome: settled ? "settled" : "already_settled", decision };
    }
    case "record_unpaid": {
      const moved = await store.recordUnpaid(charge, {
        status: decision.status,
        providerReference: verified.providerReference,
        reason: decision.reason,
      });
      return { outcome: moved ? decision.status : "pending", decision };
    }
    case "wait":
      return { outcome: "pending", decision };
    case "refuse":
      return {
        outcome: decision.reason === "already_settled" ? "already_settled" : "refused",
        decision,
      };
  }
}
