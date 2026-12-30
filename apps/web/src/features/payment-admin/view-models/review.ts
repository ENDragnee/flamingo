import type { PaymentReviewEntry } from "@waldo/api-client";
import { etb, santim } from "@waldo/shared";
import { refusalOf } from "@/shared/api-refusal";
import { METHOD_LABEL } from "./labels";

/** Why a payment is listed (EPIC-04/D10). */
export const FLAG = {
  manual: { label: "Manual", tone: "waiting" },
  overpayment: { label: "Overpayment", tone: "trouble" },
} as const satisfies Record<PaymentReviewEntry["flag"], object>;

/** What was paid: a bill, or a room's folio (EPIC-06/D17). */
export function paidFor({ bill, folio }: PaymentReviewEntry): { label: string; kind: string } {
  if (bill) return { label: bill.label, kind: `Bill #${bill.number}` };
  return { label: folio?.label ?? "Room payment", kind: "Room folio" };
}

/** Tells one entry from the others: "Table 4, Telebirr 570.00 ETB". */
export const entryName = (entry: PaymentReviewEntry): string =>
  `${paidFor(entry).label}, ${METHOD_LABEL[entry.payment.method]} ${etb(santim(entry.payment.amount))}`;

/**
 * What is owed back for an overpayment, or `null` for any other. None of it
 * paid for anything, so the tip that came with it goes back too (EPIC-04/D9).
 */
export const toGiveBack = ({ flag, payment }: PaymentReviewEntry): string | null =>
  flag === "overpayment" ? etb(santim(payment.amount + payment.tip)) : null;

export const reviewRefusalOf = (error: unknown) =>
  refusalOf(error, {
    changedElsewhere: "Someone else already reviewed this payment.",
    notFound: "This payment is no longer on the list.",
  });
