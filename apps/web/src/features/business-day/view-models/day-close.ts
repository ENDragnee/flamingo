import { ApiError, type CloseDay, type PaymentMethod } from "@waldo/api-client";
import { etb, santim, type Santim } from "@waldo/shared";
import { refusalOf, refusalReason, type Refusal } from "@/shared/api-refusal";
import { readFloat } from "./business-day";

export const METHOD_LABEL: Readonly<Record<PaymentMethod, string>> = {
  cash: "Cash",
  card: "Card",
  telebirr: "Telebirr",
  cbe_birr: "CBE Birr",
  mpesa: "M-Pesa",
  room: "Room",
};

export const closedDayPath = (id: string) => `/cashier/days/${id}` as const;

/** Counted less expected in words: "150.00 ETB short". */
export function drawerText(difference: Santim): string {
  if (difference === 0) return "Right";
  return `${etb(santim(Math.abs(difference)))} ${difference < 0 ? "short" : "over"}`;
}

/** What is typed at the close. */
export interface TypedClose {
  counted: string;
  note: string;
}
export type CloseField = "countedCash" | "note";
export type CloseProblems = Partial<Record<CloseField, string>>;

/** Counted less expected, or `null` until an amount is typed. The API works out the one it keeps. */
export function differenceOf(counted: string, expectedCash: number): Santim | null {
  const read = readFloat(counted);
  return "problem" in read ? null : santim(read.float - expectedCash);
}

/** The close as typed, or what is missing: a difference needs a note (DEC-0009). */
export function readClose(
  { counted, note: typedNote }: TypedClose,
  expectedCash: number,
): { body: CloseDay } | { problems: CloseProblems } {
  const read = readFloat(counted);
  if ("problem" in read) return { problems: { countedCash: read.problem } };
  const note = typedNote.trim();
  const difference = read.float - expectedCash;
  if (difference !== 0 && !note) {
    const state = difference < 0 ? "short" : "over";
    return { problems: { note: `The drawer is ${state}: say why before closing` } };
  }
  return { body: { countedCash: read.float, ...(note ? { note } : {}) } };
}

/** Why the day was not closed, and which state of the day it speaks of. */
export interface CloseRefusal extends Refusal {
  about: "open_bills" | "closed" | "count";
}

export function closeDayRefusalOf(error: unknown): CloseRefusal {
  const first = "Someone else just closed the day.";
  const refusal = refusalOf(error, { changedElsewhere: first, notFound: first });
  const reason = refusalReason(error);
  if (reason === "open_bills") return { ...refusal, about: "open_bills" };
  const closed =
    reason === "day_not_open" || (error instanceof ApiError && error.code === "record_changed");
  return { ...refusal, about: closed ? "closed" : "count" };
}

/** Why a closed day can't be shown. The day may be open still. */
export const closedDayRefusalText = (error: unknown): string => {
  const missing = "There is no closed day at this address.";
  return refusalOf(error, { changedElsewhere: missing, notFound: missing }).message;
};

const DATE = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/** "2026-12-29" as "Tuesday 29 December 2026": a closed day may be from another year. */
export const fullDayName = (businessDate: string): string =>
  DATE.format(new Date(`${businessDate}T00:00:00Z`)).replace(",", "");

/** A moment on this device's clock, with its date: a day often closes after midnight. */
export const momentText = (moment: string): string =>
  new Date(moment)
    .toLocaleString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    })
    .replace(",", "");
