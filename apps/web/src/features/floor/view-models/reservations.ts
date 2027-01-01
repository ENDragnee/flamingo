import type { UpcomingReservation, UpcomingReservations } from "@waldo/api-client";
import { partyText } from "@/shared/reservation-words";
import type { SeatingBooking } from "@/shared/seat-reservation";
import type { VenueClock } from "@/shared/venue-clock";
import type { BoardSection, BoardTable } from "./tables";

/** A table's next booking, as its tile says it. */
export interface TableBooking {
  /** "Reserved 20:00". */
  reserved: string;
  /** "Saba, 6 guests". */
  guest: string;
  late: boolean;
  /** As the server gave it, for seating the guests. */
  reservation: UpcomingReservation;
}

/** The board's reservations by the id of their table or section (EPIC-05/D11). */
export interface BoardBookings {
  tables: ReadonlyMap<string, TableBooking>;
  /** "2 bookings at 19:00": those for any table in the section. */
  sections: ReadonlyMap<string, string>;
}

export const NO_BOOKINGS: BoardBookings = { tables: new Map(), sections: new Map() };

const tableBooking = (reservation: UpcomingReservation, clock: VenueClock): TableBooking => ({
  reserved: `Reserved ${clock.time(reservation.startsAt)}`,
  guest: `${reservation.guestName}, ${partyText(reservation.partySize)}`,
  late: reservation.late,
  reservation,
});

/** A table's booking as "Seat" takes it: the answer leaves out the table and section it is for. */
export const seatingBooking = (
  { id, guestName, partySize }: UpcomingReservation,
  table: Pick<BoardTable, "id" | "label">,
  section: Pick<BoardSection, "name">,
): SeatingBooking => ({
  id,
  guestName,
  partySize,
  table: { id: table.id, label: table.label },
  section: { name: section.name },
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
