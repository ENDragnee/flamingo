import type { RejectReason as RejectReasonOrNone } from "@waldo/api-client";

export type RejectReason = NonNullable<RejectReasonOrNone>;

/** The four reasons a cashier sends a round back for, in the cashier-approval spec's order. */
export const REJECT_REASONS: readonly { reason: RejectReason; label: string }[] = [
  { reason: "item_unavailable", label: "Item unavailable" },
  { reason: "wrong_table", label: "Wrong table" },
  { reason: "needs_clarification", label: "Needs clarification" },
  { reason: "other", label: "Other" },
];

export const rejectReasonText = (reason: RejectReason): string =>
  REJECT_REASONS.find((one) => one.reason === reason)!.label;
