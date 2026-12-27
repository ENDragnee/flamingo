/**
 * When a bill may be paid (EPIC-04/D2). Pure: the use cases pass in what
 * they read under the bill's row lock.
 */

/** Why payment is not open yet; `closed` is the use case's, for a bill no longer open. */
export type PaymentLockReason = "nothing_served" | "not_served" | "adjustment_pending" | "closed";

/** The message each reason shows on the payment sheet. */
export const PAYMENT_LOCK_TEXT: Readonly<Record<PaymentLockReason, string>> = {
  nothing_served: "Nothing has been served on this bill yet",
  not_served: "Payment unlocks once every item is served",
  adjustment_pending: "Waiting for admin approval",
  closed: "This bill is closed",
};

/**
 * `null` (unlocked) only for a bill with at least one round, every round
 * `served`, and no adjustment waiting for admin. A draft, pending, rejected
 * or approved round locks it (spec "One ticket still preparing").
 */
export function paymentLock(
  rounds: readonly { status: string }[],
  adjustments: readonly { status: string }[],
): Exclude<PaymentLockReason, "closed"> | null {
  if (rounds.length === 0) return "nothing_served";
  if (rounds.some((round) => round.status !== "served")) return "not_served";
  if (adjustments.some((adjustment) => adjustment.status === "pending_approval")) {
    return "adjustment_pending";
  }
  return null;
}
