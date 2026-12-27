/**
 * The `lounge` module (EPIC-05/D1): reservations for sections and tables.
 * Its use cases arrive feature by feature, each from its own file in
 * `services/`, with one export line here.
 */
export { changeReservation, createReservation } from "./services/booking";
export { getLoungeSettings, updateLoungeSettings } from "./services/settings";

// FEATURE-0503: seating (services/seating.ts).

// FEATURE-0504: cancel, no-show, left without ordering and endWithBill (services/ending.ts).

// FEATURE-0505: the Reservations list and the table board (services/lists.ts).

export {
  canMarkNoShow,
  canSeat,
  capacityWarning,
  isChangeable,
  isEnded,
  isLate,
  isLive,
  LATE_AFTER_MINUTES,
  nextStatus,
  overlaps,
  RESERVATION_TRANSITIONS,
  reservationWindow,
  SEATING_OPENS_MINUTES,
  seatableTables,
  START_GRACE_MINUTES,
  startsTooLongAgo,
  UPCOMING_HOURS,
  windowMinutes,
  type CandidateTable,
  type ReservationAction,
  type ReservationWindow,
  type SeatingReservation,
  type TimedReservation,
} from "./domain/reservation";
export { localTimeOf, zonedInstant } from "./domain/local-time";
export { toReservationView, type ReservationRecord } from "./domain/view";
export type { CacheInvalidation, CachedData, Ctx, DomainError } from "../context";
