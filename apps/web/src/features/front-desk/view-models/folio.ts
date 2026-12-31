import type {
  Folio,
  FolioLine,
  FolioPayment,
  ReverseFolioLine,
  RoomBoard,
  StartFolioCharge,
} from "@waldo/api-client";
import { guestPhoneSchema } from "@waldo/contracts";
import { etb, parseEtb, santim } from "@waldo/shared";
import { refusalOf, refusalReason, type Refusal } from "@/shared/api-refusal";
import type { ShownCharge } from "@/shared/charges";
import {
  isCharged,
  METHOD_LABEL,
  readTaken,
  type ChargedMethod,
  type ManualMethod,
  type TakenEntry,
} from "@/shared/payment-methods";

/** A guest's folio: its lines, the payments on it and its corrections (EPIC-06/D16 to D18). */

/** Who posted a line. A later night has nobody: the night audit did (EPIC-06/D16). */
export const postedByText = ({ postedBy }: Pick<FolioLine, "postedBy">): string =>
  postedBy?.name ?? "Night audit";

/** A night or a charged bill, once. A payment is never changed (EPIC-06/D18). */
export const canReverse = (
  { status }: Pick<Folio, "status">,
  { kind, reversed }: Pick<FolioLine, "kind" | "reversed">,
): boolean => status === "open" && !reversed && (kind === "night" || kind === "room_charge");

/** A folio is due for as long as it is there, so a charge can always wait on it. */
export const chargeTargetOf = ({ id, pendingCharge }: Pick<Folio, "id" | "pendingCharge">) =>
  ({ id, status: "due", pendingCharge }) as const;

/**
 * The folio's last charge as the sheet shows it. A bill's part is paid once
 * its charge is confirmed; a folio may take more, so there it is over as soon
 * as the folio was read again.
 */
export const folioChargeOf = (
  { pendingCharge }: Pick<Folio, "pendingCharge">,
  shown: ShownCharge | null,
): ShownCharge | null => (shown?.state === "confirmed" && !pendingCharge ? null : shown);

// ── Taking a payment (EPIC-06/D17) ────────────────────────────────────────

export const FOLIO_ENTRIES = [
  { value: "counter", label: "Cash" },
  { value: "telebirr", label: METHOD_LABEL.telebirr },
  { value: "cbe_birr", label: METHOD_LABEL.cbe_birr },
  { value: "card", label: METHOD_LABEL.card },
  { value: "manual", label: "Enter by hand" },
] as const satisfies readonly { value: TakenEntry | ChargedMethod; label: string }[];

/** A payment on the folio as typed. */
export interface FolioPaymentDraft {
  entry: TakenEntry | ChargedMethod;
  /** What is entered by hand. */
  method: ManualMethod;
  /** `null` while it is the balance due. */
  amount: string | null;
  phone: string;
  reference: string;
  reason: string;
}

export type FolioPaymentField = "amount" | "phone" | "reference" | "reason";
export type FolioPaymentProblems = Partial<Record<FolioPaymentField, string>>;

export const NO_FOLIO_PAYMENT: FolioPaymentDraft = {
  entry: "counter",
  method: "telebirr",
  amount: null,
  phone: "",
  reference: "",
  reason: "",
};

/** "3500", "3500.50": the balance as staff would type it. */
export const amountText = (amount: number): string =>
  (amount / 100).toFixed(amount % 100 === 0 ? 0 : 2);

/** A payment as it is sent: taken by staff, or charged through the provider. */
export type SentFolioPayment =
  | { kind: "take"; body: FolioPayment }
  | { kind: "charge"; body: StartFolioCharge };

/** The payment to send, or what to fix first. Whether it is more than is due is the API's to say. */
export function readFolioPayment(
  draft: FolioPaymentDraft,
  balance: number,
  cardReason: boolean,
): { sent: SentFolioPayment; problems?: never } | { sent?: never; problems: FolioPaymentProblems } {
  const { entry } = draft;
  const amount = draft.amount === null ? balance : parseEtb(draft.amount);
  const wrongAmount: FolioPaymentProblems =
    amount === null
      ? { amount: "Enter an amount in birr, like 100 or 100.50" }
      : amount <= 0
        ? { amount: "Enter an amount above zero" }
        : {};

  if (isCharged(entry)) {
    // The API refuses a phone number for a card: its form opens on this device.
    const phone = entry === "card" ? null : guestPhoneSchema.safeParse(draft.phone);
    if (phone?.success === false) {
      return { problems: { ...wrongAmount, phone: phone.error.issues[0]!.message } };
    }
    return amount === null || amount <= 0
      ? { problems: wrongAmount }
      : {
          sent: {
            kind: "charge",
            body: { method: entry, ...(phone && { phone: phone.data }), amount },
          },
        };
  }

  const read = readTaken({ ...draft, entry }, cardReason);
  if ("problems" in read) return { problems: { ...wrongAmount, ...read.problems } };
  return amount === null || amount <= 0
    ? { problems: wrongAmount }
    : { sent: { kind: "take", body: { ...read.taken, amount } } };
}

/** What to say once staff took a payment. */
export const takenText = ({ amount, method }: Pick<FolioPayment, "amount" | "method">): string =>
  `${etb(santim(amount))} taken by ${METHOD_LABEL[method]}.`;

const FOLIO_GONE = {
  changedElsewhere: "The folio changed meanwhile. Look at it again, then try again.",
  notFound: "This folio is no longer there.",
};

/** Why a payment was not taken, in the API's words. */
export const folioPaymentRefusalOf = (error: unknown): Refusal => refusalOf(error, FOLIO_GONE);

/** Why the folio can't be shown. */
export const folioErrorText = (error: unknown): string =>
  `Couldn't load the folio: ${folioPaymentRefusalOf(error).message}`;

// ── Reversing a line (EPIC-06/D18) ────────────────────────────────────────

/** The longest reason the API takes. */
export const REASON_MAX = 200;

export interface ReversalDraft {
  reason: string;
  /** The room a charged bill belongs to, and its guest's surname; "" to only reverse it. */
  roomId: string;
  surname: string;
}

export const NO_REVERSAL: ReversalDraft = { reason: "", roomId: "", surname: "" };

export type ReversalProblems = Partial<Record<keyof ReversalDraft, string>>;

/** A reversal as it is sent, with what is said of it after. */
export interface SentReversal {
  lineId: string;
  description: string;
  /** The other room's number, when the charge moves. */
  room: string | null;
  body: ReverseFolioLine;
}

/** The rooms with a guest in them, but the folio's own: where a charge can belong instead. */
export const otherOccupiedRooms = (
  { rooms }: Pick<RoomBoard, "rooms">,
  { booking }: Pick<Folio, "booking">,
): { id: string; number: string }[] =>
  rooms
    .filter(({ id, stay }) => stay !== null && id !== booking.room?.id)
    .map(({ id, number }) => ({ id, number }));

/** The reversal to send, or what to fix first. Whether the surname is right is the API's to say. */
export function readReversal(
  draft: ReversalDraft,
): { body: ReverseFolioLine; problems?: never } | { body?: never; problems: ReversalProblems } {
  const reason = draft.reason.trim();
  const surname = draft.surname.trim();
  const moves = draft.roomId !== "";
  if (!reason || (moves && !surname)) {
    return {
      problems: {
        ...(!reason && { reason: "Say why the line is reversed" }),
        ...(moves && !surname && { surname: "Enter the guest's surname" }),
      },
    };
  }
  return { body: { reason, ...(moves && { moveTo: { roomId: draft.roomId, surname } }) } };
}

export const reversedText = ({ description, room }: SentReversal): string =>
  room === null ? `Reversed: ${description}.` : `Moved to room ${room}: ${description}.`;

/** Why a line was not reversed, in the API's words, at the field it is about. */
export function reversalRefusalOf(error: unknown): Refusal {
  const refusal = refusalOf(error, FOLIO_GONE);
  if (refusalReason(error) === "room_not_occupied") {
    return { ...refusal, fields: { roomId: refusal.message } };
  }
  const { fields } = refusal;
  const roomId = fields["moveTo.roomId"] ?? fields["moveTo"];
  const surname = fields["moveTo.surname"];
  return {
    ...refusal,
    fields: { ...fields, ...(roomId && { roomId }), ...(surname && { surname }) },
  };
}
