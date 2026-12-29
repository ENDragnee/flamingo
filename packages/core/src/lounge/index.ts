/**
 * The `lounge` module (EPIC-05/D1): reservations for sections and tables.
 * Its use cases arrive feature by feature, each from its own file in
 * `services/`, with one export line here.
 */
export { changeReservation, createReservation } from "./services/booking";
export { getLoungeSettings, updateLoungeSettings } from "./services/settings";

export { listSeatableTables, seatReservation } from "./services/seating";

export { cancelReservation, endWithBill, leftWithoutOrdering, markNoShow } from "./services/ending";

export { listReservationsView, upcomingReservations } from "./services/lists";
export { listViewOf, localDateOf, localDay, upcomingBoard, type LocalDay } from "./domain/lists";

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

/** A website lounge request's availability hint for front desk (FEATURE-0803, EPIC-08/D10). */
export {
  requestTableAvailability,
  type TableRequestQuery,
  type TableRequestVerdict,
} from "./services/request-availability";

// FEATURE-0804: `createReservationIn` and `reservationRaceRefusal`, `createReservation`'s body inside a caller's transaction (`services/booking.ts`)

export type { CacheInvalidation, CachedData, Ctx, DomainError } from "../context";
