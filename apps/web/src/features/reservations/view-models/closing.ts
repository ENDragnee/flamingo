import { ApiError, type CancelReservation, type Reservation } from "@waldo/api-client";
import { refusalOf, refusalReason } from "@/shared/api-refusal";
import type { VenueClock } from "@/shared/venue-clock";

/** How staff end a reservation (EPIC-05/D9, D10). */
export type Ending =
  | { kind: "cancelled"; body: CancelReservation }
  | { kind: "no_show" }
  | { kind: "left" };

/** The two ways to close a booking, in v4's order. */
export const CLOSINGS = [
  { kind: "cancelled", label: "Cancelled" },
  { kind: "no_show", label: "No-show" },
] as const;

export type Closing = (typeof CLOSINGS)[number]["kind"];

/** The closing as chosen, or `null` with nothing chosen. Only a cancellation keeps a note. */
export function readClosing(closing: Closing | null, note: string): Ending | null {
  if (closing !== "cancelled") return closing && { kind: closing };
  const said = note.trim();
  return { kind: closing, body: said ? { note: said } : {} };
}

/** Which booking is being closed: "Saba, V1, Wed 30 Dec at 20:00". */
export const closingName = (
  { guestName, table, section, startsAt }: Reservation,
  clock: VenueClock,
): string =>
  `${guestName}, ${table?.label ?? section.name}, ${clock.date(startsAt)} at ${clock.time(startsAt)}`;

/** What to say once it went through. */
export function endedText(guestName: string, { kind }: Ending): string {
  switch (kind) {
    case "cancelled":
      return `${guestName}: cancelled.`;
    case "no_show":
      return `${guestName}: marked a no-show.`;
    case "left":
      return `${guestName}: left without ordering. The table is free.`;
  }
}

export const endingRefusalOf = (error: unknown) =>
  refusalOf(error, {
    changedElsewhere: "Someone else has just changed this reservation.",
    notFound: "This reservation is no longer there.",
  });

/**
 * Whether a refused "Left without ordering" is still worth saying. Once the
 * party is no longer seated, only "it was not seated" is, which is the
 * refusal the API gives no reason with (EPIC-05/D9); an order on a bill that
 * has since been paid is not.
 */
export const leftRefusalStands = (status: Reservation["status"], error: unknown): boolean =>
  status === "seated" ||
  (error instanceof ApiError && error.code === "conflict" && refusalReason(error) === undefined);
