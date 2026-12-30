import type { UpcomingReservation, UpcomingReservations } from "@waldo/api-client";
import { partyText } from "@/shared/reservation-words";
import type { VenueClock } from "@/shared/venue-clock";

/** A table's next booking, as its tile says it. */
export interface TableBooking {
  /** "Reserved 20:00". */
  reserved: string;
  /** "Saba, 6 guests". */
  guest: string;
  late: boolean;
}

/** The board's reservations by the id of their table or section (EPIC-05/D11). */
export interface BoardBookings {
  tables: ReadonlyMap<string, TableBooking>;
  /** "2 bookings at 19:00": those for any table in the section. */
  sections: ReadonlyMap<string, string>;
}

export const NO_BOOKINGS: BoardBookings = { tables: new Map(), sections: new Map() };

const tableBooking = (
  { guestName, partySize, startsAt, late }: UpcomingReservation,
  clock: VenueClock,
): TableBooking => ({
  reserved: `Reserved ${clock.time(startsAt)}`,
  guest: `${guestName}, ${partyText(partySize)}`,
  late,
});

/** The server has already picked each table's next one, within the next 3 hours. */
export const boardBookings = (
  { tables, sections }: UpcomingReservations,
  clock: VenueClock,
): BoardBookings => ({
  tables: new Map(
    tables.map(({ tableId, reservation }) => [tableId, tableBooking(reservation, clock)]),
  ),
  sections: new Map(
    // The time is the first one's: the answer has no other.
    sections.map(({ sectionId, count, firstStartsAt }) => [
      sectionId,
      `${count} ${count === 1 ? "booking" : "bookings"} at ${clock.time(firstStartsAt)}`,
    ]),
  ),
});
