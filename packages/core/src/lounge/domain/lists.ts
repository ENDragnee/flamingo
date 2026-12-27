import type { ReservationListView, ReservationStatus } from "@waldo/contracts";
import { zonedInstant } from "./local-time";
import { isLate, UPCOMING_HOURS } from "./reservation";

/**
 * The Reservations list's views and the table board's bookings
 * (EPIC-05/D11), as pure rules. The repository's queries say the same in
 * SQL; a test holds the two together.
 */

const HOUR = 3_600_000;

/** Today's local date in `timeZone`: from its midnight to the next one. */
export interface LocalDay {
  start: Date;
  end: Date;
}

const dateFormatters = new Map<string, Intl.DateTimeFormat>();

/** The venue's local date of `instant`, "YYYY-MM-DD". */
export function localDateOf(instant: Date, timeZone: string): string {
  let formatter = dateFormatters.get(timeZone);
  if (!formatter) {
    // en-CA writes dates as YYYY-MM-DD.
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    dateFormatters.set(timeZone, formatter);
  }
  return formatter.format(instant);
}

/** The local day `now` falls on, from midnight to midnight in `timeZone`. */
export function localDay(now: Date, timeZone: string): LocalDay {
  const date = localDateOf(now, timeZone);
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const next = new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
  return {
    start: zonedInstant(date, "00:00", timeZone),
    end: zonedInstant(next, "00:00", timeZone),
  };
}

/** What the list's views read of a reservation. */
export interface ListedReservation {
  status: ReservationStatus;
  startsAt: Date;
  endsAt: Date;
}

/**
 * The view a reservation is listed in (D11). Today: it starts on today's
 * local date, or it is seated, or it is booked and its window has not ended
 * (a 23:00 booking still running after midnight). Coming up: later dates.
 * Past: earlier dates, including a booked one whose window ended unclosed
 * ("Not closed", D10).
 */
export function listViewOf(
  reservation: ListedReservation,
  day: LocalDay,
  now: Date,
): ReservationListView {
  const { status, startsAt, endsAt } = reservation;
  if (startsAt >= day.start && startsAt < day.end) return "today";
  if (status === "seated") return "today";
  if (startsAt >= day.end) return "upcoming";
  if (status === "booked" && endsAt > now) return "today";
  return "past";
}

/** The end of the board's look-ahead: bookings that start before it are shown (D11). */
export function upcomingHorizon(now: Date): Date {
  return new Date(now.getTime() + UPCOMING_HOURS * HOUR);
}

/** A booked reservation the board may show, as the repository reads it. */
export interface BoardBooking {
  id: string;
  guestName: string;
  partySize: number;
  startsAt: Date;
  endsAt: Date;
  status: ReservationStatus;
  sectionId: string | null;
  tableId: string | null;
}

/**
 * Does the board show this booking at `now`? Booked, its window not ended,
 * and starting within the next 3 hours; a late one is still shown (D10, D11).
 */
export function isUpcoming(booking: ListedReservation, now: Date): boolean {
  return (
    booking.status === "booked" && booking.endsAt > now && booking.startsAt < upcomingHorizon(now)
  );
}

export interface UpcomingBoard {
  tables: {
    tableId: string;
    reservation: {
      id: string;
      guestName: string;
      partySize: number;
      startsAt: Date;
      endsAt: Date;
      late: boolean;
    };
  }[];
  sections: { sectionId: string; count: number; firstStartsAt: Date }[];
}

/**
 * The board's reservations (D11): each table's next booking, and each
 * section's count of section bookings with the first one's start. A table
 * booking holds `tableId`; a section booking `sectionId` and no table.
 * Tables and sections in the order their first booking starts.
 */
export function upcomingBoard(bookings: readonly BoardBooking[], now: Date): UpcomingBoard {
  const shown = bookings
    .filter((booking) => isUpcoming(booking, now))
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime() || a.id.localeCompare(b.id));

  const tables = new Map<string, UpcomingBoard["tables"][number]>();
  const sections = new Map<string, UpcomingBoard["sections"][number]>();
  for (const booking of shown) {
    if (booking.tableId !== null) {
      if (tables.has(booking.tableId)) continue;
      tables.set(booking.tableId, {
        tableId: booking.tableId,
        reservation: {
          id: booking.id,
          guestName: booking.guestName,
          partySize: booking.partySize,
          startsAt: booking.startsAt,
          endsAt: booking.endsAt,
          late: isLate(booking, now),
        },
      });
    } else if (booking.sectionId !== null) {
      const section = sections.get(booking.sectionId);
      if (section) section.count += 1;
      else
        sections.set(booking.sectionId, {
          sectionId: booking.sectionId,
          count: 1,
          firstStartsAt: booking.startsAt,
        });
    }
  }
  return { tables: [...tables.values()], sections: [...sections.values()] };
}
