import type { BookingWithContact, CancelBooking } from "@waldo/api-client";
import { refusalOf, refusalReason, type Refusal } from "@/shared/api-refusal";
import { dateText, stayText } from "@/shared/inn-words";
import { daysAfter } from "./booking-form";
import { placeText } from "./bookings";

/** How a booking ends before check-in (EPIC-06/D10). */
export type Ending = { kind: "cancelled"; body: CancelBooking } | { kind: "no_show" };

export const CLOSINGS = [
  { kind: "cancelled", label: "Cancelled" },
  { kind: "no_show", label: "No-show" },
] as const satisfies readonly { kind: Ending["kind"]; label: string }[];

/** What to send, or `null` with nothing chosen. Only a cancellation keeps a note. */
export function readClosing(closing: Ending["kind"] | null, note: string): Ending | null {
  if (closing !== "cancelled") return closing && { kind: closing };
  const said = note.trim();
  return { kind: closing, body: said ? { note: said } : {} };
}

/** Which booking is being closed: "Ahmed Ali, Room 104, Wed 30 Dec to Fri 1 Jan". */
export const closingName = (booking: BookingWithContact): string =>
  `${booking.guest.fullName}, ${placeText(booking)}, ${stayText(booking)}`;

/** What to say once it went through. Both free the nights at once (EPIC-06/D10). */
export const closedText = ({ guest }: BookingWithContact, { kind }: Ending): string =>
  `${guest.fullName}: ${kind === "cancelled" ? "cancelled" : "marked a no-show"}. The nights are free again.`;

/** Why it is no longer a booking to close, when someone else was first; `null` for any other refusal. */
export function lateText(error: unknown): string | null {
  switch (refusalReason(error)) {
    case "checked_in":
      return "Someone else has checked the guest in, so nothing was closed. This is how the booking is now.";
    case "not_live":
      return "Someone else closed this booking first, so yours was not saved. This is how it is now.";
    default:
      return null;
  }
}

/**
 * Whether it is too early for a no-show is the API's to say, on the venue's
 * clock. The first possible day is the booking's own, so it can be named.
 */
export function closingRefusalOf(
  error: unknown,
  { checkInDate }: Pick<BookingWithContact, "checkInDate">,
): Refusal {
  const refusal = refusalOf(error, {
    changedElsewhere: "Someone else has just changed this booking.",
    notFound: "This booking is no longer there.",
  });
  return refusalReason(error) === "not_started"
    ? {
        ...refusal,
        message: `${refusal.message}. It can be a no-show from ${dateText(daysAfter(checkInDate, 1))}.`,
      }
    : refusal;
}
