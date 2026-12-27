import type { BookingStatus, FolioLineKind, InnConflictReason, RoomStatus } from "@waldo/contracts";
import { addDays, nightsOf, type InnDay, type LocalDate } from "./dates";

/**
 * The inn's rules (EPIC-06/D2, D3, D7, D12, D16, D18, D19), pure: the use
 * cases read the rows, lock them in D1's order, and ask these.
 */

/** What the rules read of a booking. */
export interface StayFacts {
  status: BookingStatus;
  checkInDate: LocalDate;
  checkOutDate: LocalDate;
}

// ── States (D2) ───────────────────────────────────────────────────────────

/** The booking actions of D2 and the status each needs and leads to. */
export const BOOKING_TRANSITIONS = {
  check_in: { from: ["booked"], to: "checked_in" },
  check_out: { from: ["checked_in"], to: "checked_out" },
  cancel: { from: ["booked"], to: "cancelled" },
  no_show: { from: ["booked"], to: "no_show" },
} as const satisfies Record<string, { from: readonly BookingStatus[]; to: BookingStatus }>;
export type BookingAction = keyof typeof BOOKING_TRANSITIONS;

/** The room actions of D2 and the statuses each needs and leads to. */
export const ROOM_TRANSITIONS = {
  check_in: { from: ["ready"], to: "occupied" },
  move_in: { from: ["ready"], to: "occupied" },
  check_out: { from: ["occupied"], to: "dirty" },
  move_out: { from: ["occupied"], to: "dirty" },
  start_cleaning: { from: ["dirty"], to: "cleaning" },
  finish_cleaning: { from: ["cleaning"], to: "ready" },
  out_of_order: { from: ["ready", "dirty", "cleaning"], to: "out_of_order" },
  fixed: { from: ["out_of_order"], to: "dirty" },
} as const satisfies Record<string, { from: readonly RoomStatus[]; to: RoomStatus }>;
export type RoomAction = keyof typeof ROOM_TRANSITIONS;

/** The status `action` leads to from `status`, or `null` when it is not allowed then. */
export function nextBookingStatus(
  status: BookingStatus,
  action: BookingAction,
): BookingStatus | null {
  const step = BOOKING_TRANSITIONS[action];
  return (step.from as readonly BookingStatus[]).includes(status) ? step.to : null;
}

/** The status `action` leads to from `status`, or `null` when it is not allowed then. */
export function nextRoomStatus(status: RoomStatus, action: RoomAction): RoomStatus | null {
  const step = ROOM_TRANSITIONS[action];
  return (step.from as readonly RoomStatus[]).includes(status) ? step.to : null;
}

/** Booked or checked in: it holds its nights (`booking_room_no_overlap`, D7). */
export function isLiveBooking(status: BookingStatus): boolean {
  return status === "booked" || status === "checked_in";
}

/** Checked out, cancelled or a no-show: nothing changes it any more (D2). */
export function isFinalBooking(status: BookingStatus): boolean {
  return !isLiveBooking(status);
}

// ── Today's words (D3, D21) ───────────────────────────────────────────────

/** A booking may start on the night in progress or later (D3), so a 02:00 walk-in books last night. */
export function canStartOn(checkInDate: LocalDate, day: InnDay): boolean {
  return checkInDate >= day.currentNight;
}

/**
 * Why check-in is refused now, or `null` when it is allowed (D3, D11):
 * `booked`, `today >= checkInDate` and `currentNight < checkOutDate`.
 */
export function checkInRefusal(stay: StayFacts, day: InnDay): InnConflictReason | null {
  if (stay.status === "checked_in") return "checked_in";
  if (stay.status !== "booked") return "not_live";
  if (day.today < stay.checkInDate) return "not_arrived";
  if (day.currentNight >= stay.checkOutDate) return "stay_over";
  return null;
}

export function canCheckIn(stay: StayFacts, day: InnDay): boolean {
  return checkInRefusal(stay, day) === null;
}

/** `booked` and `today > checkInDate`: the guest may still arrive on the arrival date (D10). */
export function canMarkNoShow(stay: StayFacts, day: InnDay): boolean {
  return stay.status === "booked" && day.today > stay.checkInDate;
}

/**
 * An arrival on the board (D21): `booked`, `checkInDate <= today` and
 * `currentNight < checkOutDate`. A guest booked from yesterday is still
 * arriving until the stay ends.
 */
export function isArriving(stay: StayFacts, day: InnDay): boolean {
  return (
    stay.status === "booked" &&
    stay.checkInDate <= day.today &&
    day.currentNight < stay.checkOutDate
  );
}

/** An arrival whose check-in date is before today: "Late" (D21). */
export function isLateArrival(stay: StayFacts, day: InnDay): boolean {
  return isArriving(stay, day) && stay.checkInDate < day.today;
}

/** Booked and its stay has passed: "Not closed", for no-show or cancel (D10, D21). */
export function isNotClosed(stay: StayFacts, day: InnDay): boolean {
  return stay.status === "booked" && stay.checkOutDate <= day.currentNight;
}

/** Booked for a later date: "Coming up" (D21). */
export function isUpcoming(stay: StayFacts, day: InnDay): boolean {
  return stay.status === "booked" && stay.checkInDate > day.today;
}

/** `checked_in` and `checkOutDate <= today` (D3). */
export function isDueOut(stay: StayFacts, day: InnDay): boolean {
  return stay.status === "checked_in" && stay.checkOutDate <= day.today;
}

/** `checked_in` and `checkOutDate <= currentNight`: still in after the check-out time (D3). */
export function isOverdue(stay: StayFacts, day: InnDay): boolean {
  return stay.status === "checked_in" && stay.checkOutDate <= day.currentNight;
}

// ── Nights (D12) ──────────────────────────────────────────────────────────

/**
 * The nights due and not yet posted, oldest first (D3, D12): N with
 * `checkInDate <= N <= currentNight` and `N < checkOutDate`. `firstNight`
 * (at check-in) makes the first night due when it has not begun yet.
 */
export function dueNights(
  stay: { checkInDate: LocalDate; checkOutDate: LocalDate },
  posted: Iterable<LocalDate>,
  currentNight: LocalDate,
  options: { firstNight?: boolean } = {},
): LocalDate[] {
  const done = new Set(posted);
  const last =
    options.firstNight && currentNight < stay.checkInDate ? stay.checkInDate : currentNight;
  const end = last < stay.checkOutDate ? addDays(last, 1) : stay.checkOutDate;
  return nightsOf(stay.checkInDate, end).filter((night) => !done.has(night));
}

// ── Availability (D7) ─────────────────────────────────────────────────────

/** Each night with the rooms of a type still free then: capacity less occupancy, never below 0. */
export function freeByNight(
  capacity: number,
  occupancy: ReadonlyMap<LocalDate, number>,
  nights: readonly LocalDate[],
): { date: LocalDate; free: number }[] {
  return nights.map((date) => ({
    date,
    free: Math.max(0, capacity - (occupancy.get(date) ?? 0)),
  }));
}

/** The nights with no room of the type left: occupancy at or above capacity. */
export function fullNights(
  capacity: number,
  occupancy: ReadonlyMap<LocalDate, number>,
  nights: readonly LocalDate[],
): LocalDate[] {
  return freeByNight(capacity, occupancy, nights)
    .filter(({ free }) => free === 0)
    .map(({ date }) => date);
}

/** The first night with no room left, or `null` when occupancy is below capacity on every night. */
export function firstFullNight(
  capacity: number,
  occupancy: ReadonlyMap<LocalDate, number>,
  nights: readonly LocalDate[],
): LocalDate | null {
  return fullNights(capacity, occupancy, nights)[0] ?? null;
}

/** The nights a type holds more bookings than rooms, and by how many (D21's overbooked list). */
export function overbookedNights(
  capacity: number,
  occupancy: ReadonlyMap<LocalDate, number>,
  nights: readonly LocalDate[],
): { date: LocalDate; over: number }[] {
  return nights
    .map((date) => ({ date, over: (occupancy.get(date) ?? 0) - capacity }))
    .filter(({ over }) => over > 0);
}

// ── The folio (D16, D18) ──────────────────────────────────────────────────

/** What the folio rules read of a line. */
export interface FolioLineFacts {
  id: string;
  kind: FolioLineKind;
  amount: number;
  reversesId: string | null;
}

/** Σ the lines: nights and room charges positive, payments negative (D16). */
export function folioBalance(lines: readonly Pick<FolioLineFacts, "amount">[]): number {
  return lines.reduce((sum, line) => sum + line.amount, 0);
}

/**
 * Why `line` cannot be reversed, or `null` when it can (D18): only night and
 * room charge lines, once each, and never so the guest is owed money.
 */
export function reversalRefusal(
  line: FolioLineFacts,
  lines: readonly FolioLineFacts[],
): InnConflictReason | null {
  if (line.kind !== "night" && line.kind !== "room_charge") return "not_reversible";
  if (lines.some((other) => other.reversesId === line.id)) return "already_reversed";
  if (folioBalance(lines) - line.amount < 0) return "would_owe_guest";
  return null;
}

export function canReverse(line: FolioLineFacts, lines: readonly FolioLineFacts[]): boolean {
  return reversalRefusal(line, lines) === null;
}

// ── The guest (D8, D19) ───────────────────────────────────────────────────

const normal = (text: string) => text.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

/** The typed surname matches the guest's, trimmed and without regard to case (D19). */
export function surnameMatches(typed: string, surname: string): boolean {
  return normal(typed) !== "" && normal(typed) === normal(surname);
}

/** The last word of a full name, as the booking form fills the surname (D8). */
export function surnameFrom(fullName: string): string {
  return fullName.trim().split(/\s+/).at(-1) ?? "";
}
