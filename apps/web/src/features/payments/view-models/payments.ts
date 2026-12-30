import type {
  BillPart,
  BillPayment,
  GatewayMethod,
  Payment,
  PaymentLock,
  PaymentMethod,
  RecordPayment,
} from "@waldo/api-client";
import { etb, parseEtb, santim, type Santim } from "@waldo/shared";
import { refusalOf } from "@/shared/api-refusal";

export const METHOD_LABEL: Readonly<Record<PaymentMethod, string>> = {
  cash: "Cash",
  card: "Card",
  telebirr: "Telebirr",
  cbe_birr: "CBE Birr",
  mpesa: "M-Pesa",
  room: "Room",
};

/** What is charged through a provider: the guest's phone, or a card on the provider's form (EPIC-04/D8). */
export const CHARGED_METHODS = [
  "telebirr",
  "cbe_birr",
  "card",
] as const satisfies readonly GatewayMethod[];
export type ChargedMethod = (typeof CHARGED_METHODS)[number];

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

export const isCharged = (entry: PaymentMethod | Entry): entry is ChargedMethod =>
  CHARGED_METHODS.some((method) => method === entry);

/** What can be entered by hand when its provider or the POS line is down (EPIC-04/D10). */
export const MANUAL_METHODS = [
  "telebirr",
  "cbe_birr",
  "card",
] as const satisfies readonly GatewayMethod[];
export type ManualMethod = (typeof MANUAL_METHODS)[number];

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

/**
 * The payment staff take themselves, or what is missing from it. `cardReason`: a provider
 * is set for Card, so typing one in needs a reason (EPIC-04/D10, DEC-0043).
 */
export function readPayment(
  {
    entry,
    method,
    tip: typedTip,
    ...typed
  }: TypedPayment & {
    entry: Exclude<Entry, ChargedMethod | "room">;
  },
  cardReason: boolean,
): { body: RecordPayment } | { problems: PaymentProblems } {
  const problems: PaymentProblems = {};
  const tip = readTip(typedTip);
  const reference = typed.reference.trim();
  const reason = typed.reason.trim();
  const asksReason = entry === "manual" || (entry === "pos" && cardReason);

  if (tip === null) problems.tip = TIP_PROBLEM;
  if (entry !== "counter" && !reference) {
    problems.reference =
      entry === "pos" ? "Enter the POS approval reference" : "Enter the reference";
  }
  if (asksReason && !reason) {
    problems.reason =
      entry === "pos"
        ? "Say why the card is not charged through the provider"
        : "Say why it is entered by hand";
  }
  if (tip === null || Object.keys(problems).length > 0) return { problems };

  const tipped = tip > 0 ? { tip } : {};
  if (entry === "counter") return { body: { entry, method: "cash", ...tipped } };
  if (entry === "manual") return { body: { entry, method, reference, reason, ...tipped } };
  return {
    body: { entry, method: "card", reference, ...(asksReason ? { reason } : {}), ...tipped },
  };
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
