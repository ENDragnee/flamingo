import {
  ApiError,
  type BoardBooking,
  type BookingListView,
  type BookingStatus,
  type BookingWithContact,
} from "@waldo/api-client";
import type { Badge } from "@waldo/ui/components/badge";
import type { ComponentProps } from "react";
import { isUnanswered, refusalOf } from "@/shared/api-refusal";

type Tone = NonNullable<ComponentProps<typeof Badge>["tone"]>;

/** The five lists, in the order of their chips (EPIC-06/D21). */
export const VIEWS: readonly { view: BookingListView; label: string; empty: string }[] = [
  { view: "arrivals", label: "Arrivals", empty: "No arrivals today." },
  { view: "in_house", label: "In house", empty: "No guests in house." },
  { view: "departures", label: "Departures", empty: "No departures today." },
  { view: "upcoming", label: "Coming up", empty: "No bookings after today." },
  { view: "past", label: "Past", empty: "No past bookings." },
];

export const BOOKING_STATUS: Readonly<Record<BookingStatus, { label: string; tone: Tone }>> = {
  booked: { label: "Booked", tone: "brand" },
  checked_in: { label: "In house", tone: "ready" },
  checked_out: { label: "Checked out", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "trouble" },
  no_show: { label: "No-show", tone: "trouble" },
};

/** What a stay needs staff to notice, if anything. The API decides each, on the venue's clock. */
export function markOf({
  late = false,
  notClosed = false,
  dueOut = false,
  overdue = false,
}: Partial<Pick<BoardBooking, "late" | "notClosed" | "dueOut" | "overdue">>): {
  label: string;
  tone: Tone;
} | null {
  if (overdue) return { label: "Overdue", tone: "trouble" };
  if (dueOut) return { label: "Due out", tone: "waiting" };
  if (notClosed) return { label: "Not closed", tone: "trouble" };
  return late ? { label: "Late", tone: "waiting" } : null;
}

/** "Room 104", or "Any Deluxe Double" until a room is chosen. */
export const placeText = ({ room, roomType }: Pick<BoardBooking, "room" | "roomType">): string =>
  room ? `Room ${room.number}` : `Any ${roomType.name}`;

/** "1 night", "3 nights". */
export const nightsText = (nights: number): string =>
  `${nights} ${nights === 1 ? "night" : "nights"}`;

const FULL_DATE = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** "Sat 12 Dec 2026": a booking opened by its address may be from another year. */
export const fullDateText = (date: string): string =>
  FULL_DATE.format(new Date(`${date}T00:00:00Z`)).replace(",", "");

export const ID_DOCUMENT: Readonly<
  Record<NonNullable<BookingWithContact["guest"]["idDocumentType"]>, string>
> = {
  national_id: "National ID",
  passport: "Passport",
  driving_licence: "Driving licence",
  other: "Other ID",
};

/** "Passport EP1234567", or `null` before check-in, when the ID is taken. */
export const idText = ({
  idDocumentType,
  idNumber,
}: Pick<BookingWithContact["guest"], "idDocumentType" | "idNumber">): string | null =>
  idDocumentType && idNumber ? `${ID_DOCUMENT[idDocumentType]} ${idNumber}` : null;

/** Why a booking can't be shown. An address that is no id at all is `validation` to the API. */
export function bookingRefusalText(error: unknown): string {
  if (isUnanswered(error)) return "Couldn't load the booking. Reload the page to try again.";
  const missing = "There is no booking at this address.";
  if (error instanceof ApiError && error.code === "validation") return missing;
  return refusalOf(error, { changedElsewhere: missing, notFound: missing }).message;
}
