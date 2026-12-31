import type {
  BillPart,
  BillPayment,
  Payment,
  PaymentLock,
  RecordPayment,
  StartCharge,
} from "@waldo/api-client";
import { guestPhoneSchema } from "@waldo/contracts";
import { etb, parseEtb, santim, type Santim } from "@waldo/shared";
import { refusalOf } from "@/shared/api-refusal";
import {
  METHOD_LABEL,
  readTaken,
  type ChargedMethod,
  type ManualMethod,
  type TakenEntry,
} from "@/shared/payment-methods";

/** How a part is paid: a charge through a provider or to a room (EPIC-06/D19), or taken by staff themselves (EPIC-04/D4). */
export const ENTRIES = [
  { entry: "counter", label: "Cash" },
  { entry: "telebirr", label: METHOD_LABEL.telebirr },
  { entry: "cbe_birr", label: METHOD_LABEL.cbe_birr },
  { entry: "card", label: METHOD_LABEL.card },
  { entry: "room", label: "Charge to room" },
  { entry: "manual", label: "Enter by hand" },
] as const;
/** `pos` is Card too, with the POS reference typed in instead (DEC-0043). */
export type Entry = (typeof ENTRIES)[number]["entry"] | "pos";

/** Why payment is locked, in the API's words (EPIC-04/D2). */
const LOCK_TEXT: Readonly<Record<Exclude<NonNullable<PaymentLock>, "closed">, string>> = {
  nothing_served: "Nothing has been served on this bill yet",
  not_served: "Payment unlocks once every item is served",
  adjustment_pending: "Waiting for admin approval",
};

/** Due, and no guest is being charged for it. */
export const isPayable = ({ status, pendingCharge }: BillPart) =>
  status === "due" && !pendingCharge;

/**
 * The part to pay: the one chosen while it is due, else the next one. A bill
 * that is not split has one. One a guest is being charged for can be chosen,
 * to follow or cancel the charge, and comes last by itself.
 */
export const partToPay = (
  { parts }: Pick<BillPayment, "parts">,
  chosen: string | null = null,
): BillPart | undefined =>
  parts.find((part) => part.id === chosen && part.status === "due") ??
  parts.find(isPayable) ??
  parts.find(({ status }) => status === "due");

/** What keeps payment from being taken now, or `null`. */
export function blockedText({ bill, lock }: Pick<BillPayment, "bill" | "lock">): string | null {
  if (bill.status === "voided") return "This bill was voided.";
  if (bill.status === "paid" || lock === "closed") return "This bill is paid and closed.";
  return lock && LOCK_TEXT[lock];
}

/** What is typed into the sheet. */
export interface TypedPayment {
  entry: Entry;
  /** What is entered by hand. */
  method: ManualMethod;
  /** The room to charge, and its guest's surname. */
  roomId: string;
  surname: string;
  phone: string;
  tip: string;
  reference: string;
  reason: string;
}

export type PaymentField = "roomId" | "surname" | "phone" | "tip" | "reference" | "reason";
export type PaymentProblems = Partial<Record<PaymentField, string>>;

export const TIP_PROBLEM = "Enter an amount in birr, like 100 or 100.50";

/** The tip as typed, 0 when left empty, or `null` when it is no amount. */
export const readTip = (typed: string): Santim | null =>
  typed.trim() ? parseEtb(typed) : santim(0);

/** The payment staff take themselves, with its tip, or what is missing from it (`readTaken`). */
export function readPayment(
  { tip: typedTip, ...typed }: TypedPayment & { entry: TakenEntry },
  cardReason: boolean,
): { body: RecordPayment } | { problems: PaymentProblems } {
  const tip = readTip(typedTip);
  const read = readTaken(typed, cardReason);
  if (tip === null || "problems" in read) {
    return {
      problems: {
        ...(tip === null && { tip: TIP_PROBLEM }),
        ...("problems" in read && read.problems),
      },
    };
  }
  return { body: { ...read.taken, ...(tip > 0 && { tip }) } };
}

/** The charge as typed, or what is missing from it. */
export function readCharge(
  { phone: typedPhone, tip: typedTip }: Pick<TypedPayment, "phone" | "tip">,
  method: ChargedMethod,
): { body: StartCharge } | { problems: PaymentProblems } {
  const tip = readTip(typedTip);
  const tipped = tip ? { tip } : {};
  // The API refuses a phone number for a card: its form opens on the staff phone.
  if (method === "card") {
    return tip === null ? { problems: { tip: TIP_PROBLEM } } : { body: { method, ...tipped } };
  }
  const phone = guestPhoneSchema.safeParse(typedPhone);
  if (tip === null || !phone.success) {
    return {
      problems: {
        ...(phone.success ? {} : { phone: phone.error.issues[0]!.message }),
        ...(tip === null ? { tip: TIP_PROBLEM } : {}),
      },
    };
  }
  return { body: { method, phone: phone.data, ...tipped } };
}

/** A payment as it is sent. What the part comes to is only for what is said after. */
export interface SentPayment {
  partId: string;
  amountDue: number;
  body: RecordPayment;
}

/** What to say once the payment went through. */
export function paidText({ amountDue, body }: SentPayment): string {
  if (amountDue === 0) return "Closed with nothing to pay.";
  const tip = body.tip ?? 0;
  const taken = `${etb(santim(amountDue + tip))} taken by ${METHOD_LABEL[body.method]}`;
  return tip > 0 ? `${taken}, with a ${etb(santim(tip))} tip.` : `${taken}.`;
}

/** The payments already made on the bill, the first one first. */
export const paymentsOf = ({ parts }: Pick<BillPayment, "parts">): Payment[] =>
  parts.flatMap(({ payments }) => payments).sort((a, b) => a.at.localeCompare(b.at));

/** Why a payment was not taken. The API's own words say most of it. */
export const paymentRefusalOf = (error: unknown) =>
  refusalOf(error, {
    changedElsewhere: "This was already paid.",
    notFound: "The bill changed meanwhile. Check the amount, then try again.",
  });
