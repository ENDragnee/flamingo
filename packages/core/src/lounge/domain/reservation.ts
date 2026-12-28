import type { ReservationStatus } from "@waldo/contracts";
import { zonedInstant } from "./local-time";

/**
 * The lounge's pure rules (EPIC-05/D1, D2, D5, D6, D8, D10, D11). The use
 * cases in `services/` read rows and call these; nothing here touches the
 * database or the clock.
 */

const MINUTE = 60_000;

/** Seating opens this long before the start (D8, fixed: Open Questions). */
export const SEATING_OPENS_MINUTES = 120;
/** A booked reservation this long past its start is late (D10, fixed: Open Questions). */
export const LATE_AFTER_MINUTES = 30;
/** A booking may start at most this long ago (D3). */
export const START_GRACE_MINUTES = 30;
/** The table board shows bookings that start within this many hours (D11). */
export const UPCOMING_HOURS = 3;

/** A half-open window `[startsAt, endsAt)`. */
export interface ReservationWindow {
  startsAt: Date;
  endsAt: Date;
}

/** What the time rules read of a reservation. */
export interface TimedReservation extends ReservationWindow {
  status: ReservationStatus;
}

/**
 * The window a booking holds: `time` on `date` in the venue's `timeZone`,
 * for `minutes`. A 21:00 booking for 3 hours ends at 00:00 the next day.
 */
export function reservationWindow(
  date: string,
  time: string,
  minutes: number,
  timeZone: string,
): ReservationWindow {
  const startsAt = zonedInstant(date, time, timeZone);
  return { startsAt, endsAt: new Date(startsAt.getTime() + minutes * MINUTE) };
}

/** The window's length in minutes. */
export function windowMinutes({ startsAt, endsAt }: ReservationWindow): number {
  return Math.round((endsAt.getTime() - startsAt.getTime()) / MINUTE);
}

/** Do two windows meet? Half-open, so 19:00–21:00 and 21:00–23:00 do not (D5). */
export function overlaps(a: ReservationWindow, b: ReservationWindow): boolean {
  return a.startsAt < b.endsAt && b.startsAt < a.endsAt;
}

/** Booked or seated: the states that hold a table's window (D5). */
export function isLive(status: ReservationStatus): boolean {
  return status === "booked" || status === "seated";
}

/** The seat count and the party when the party is larger than the table, else `null` (D6). */
export function capacityWarning(
  partySize: number,
  seats: number,
): { partySize: number; seats: number } | null {
  return partySize > seats ? { partySize, seats } : null;
}

/** Does a booking starting at `startsAt` start more than 30 minutes before `now` (D3)? */
export function startsTooLongAgo(startsAt: Date, now: Date): boolean {
  return startsAt.getTime() < now.getTime() - START_GRACE_MINUTES * MINUTE;
}

/** A booked reservation may be seated from 2 hours before its start until its end (D8). */
export function canSeat(reservation: TimedReservation, now: Date): boolean {
  const opens = reservation.startsAt.getTime() - SEATING_OPENS_MINUTES * MINUTE;
  return (
    reservation.status === "booked" &&
    now.getTime() >= opens &&
    now.getTime() < reservation.endsAt.getTime()
  );
}

/** A booked reservation may be marked a no-show once its start has passed (D10). */
export function canMarkNoShow(reservation: TimedReservation, now: Date): boolean {
  return reservation.status === "booked" && now.getTime() > reservation.startsAt.getTime();
}

/** Booked and more than 30 minutes past its start: "Over 30 min late" (D10). */
export function isLate(reservation: TimedReservation, now: Date): boolean {
  return (
    reservation.status === "booked" &&
    now.getTime() - reservation.startsAt.getTime() > LATE_AFTER_MINUTES * MINUTE
  );
}

/** A table the seat dialog may offer, with what makes it free or not (D8). */
export interface CandidateTable {
  id: string;
  sectionId: string;
  seats: number;
  /** The table has an open bill (`bill_one_open_per_table`). */
  hasOpenBill: boolean;
  /** Its other live reservations. */
  reservations: readonly (ReservationWindow & { id: string; status: ReservationStatus })[];
}

/** What `seatableTables` reads of the reservation being seated. */
export interface SeatingReservation extends ReservationWindow {
  id: string;
  /** The booked section, for a section booking. */
  sectionId: string | null;
  /** The booked table, for a table booking. */
  tableId: string | null;
  /** The booked table's section, for a table booking. */
  tableSectionId: string | null;
}

/**
 * The tables `reservation` may be seated at `now`, the right section's
 * first, each group in the order given (pass them in floor order): for a
 * table booking its own table first, then its section's, then the rest; for
 * a section booking only that section's (D8). A table is free when it has
 * no open bill and no other live reservation meeting `[now, endsAt)` (or
 * the booked window, when seated before it starts).
 */
export function seatableTables<T extends CandidateTable>(
  reservation: SeatingReservation,
  tables: readonly T[],
  now: Date,
): T[] {
  const held: ReservationWindow = {
    startsAt: now < reservation.startsAt ? now : reservation.startsAt,
    endsAt: reservation.endsAt,
  };
  const free = tables.filter(
    (table) =>
      !table.hasOpenBill &&
      !table.reservations.some(
        (other) => other.id !== reservation.id && isLive(other.status) && overlaps(held, other),
      ),
  );
  if (reservation.sectionId !== null && reservation.tableId === null) {
    return free.filter((table) => table.sectionId === reservation.sectionId);
  }
  const rank = (table: T) =>
    table.id === reservation.tableId ? 0 : table.sectionId === reservation.tableSectionId ? 1 : 2;
  return free
    .map((table, index) => ({ table, index }))
    .sort((a, b) => rank(a.table) - rank(b.table) || a.index - b.index)
    .map(({ table }) => table);
}

// ── States (D2) ───────────────────────────────────────────────────────────

/** What staff or a bill do to a reservation. */
export type ReservationAction = "seat" | "complete" | "cancel" | "no_show";

/**
 * D2's state machine: only `booked` moves on its own actions, `seated` ends
 * only with its bill, and `completed`, `cancelled` and `no_show` are final.
 */
export const RESERVATION_TRANSITIONS: Readonly<
  Record<ReservationStatus, Partial<Record<ReservationAction, ReservationStatus>>>
> = {
  booked: { seat: "seated", cancel: "cancelled", no_show: "no_show" },
  seated: { complete: "completed" },
  completed: {},
  cancelled: {},
  no_show: {},
};

/** The status `action` moves `status` to, or `null` when D2 does not allow it. */
export function nextStatus(
  status: ReservationStatus,
  action: ReservationAction,
): ReservationStatus | null {
  return RESERVATION_TRANSITIONS[status][action] ?? null;
}

/** Only a booked reservation can be changed (D7). */
export function isChangeable(status: ReservationStatus): boolean {
  return status === "booked";
}

/** Completed, cancelled and no-show: the states that set `endedAt` (D15). */
export function isEnded(status: ReservationStatus): boolean {
  return status === "completed" || status === "cancelled" || status === "no_show";
}
