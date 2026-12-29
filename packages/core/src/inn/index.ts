/**
 * The `inn` module (EPIC-06/D1): room types, rooms, bookings, stays, folios
 * and housekeeping. Its use cases arrive feature by feature, each from its
 * own file in `services/`, with one export line here. `billing` calls the
 * tx-scoped functions below for charge to room and folio payments; `inn`
 * never imports `billing`, `service` or `lounge`.
 */
export {
  createRoom,
  createRoomType,
  listRooms,
  listRoomTypes,
  removeRoom,
  updateRoom,
  updateRoomType,
} from "./services/rooms";
export { getInnSettings, updateInnSettings } from "./services/settings";

export {
  bookingAvailability,
  cancelBooking,
  changeBooking,
  createBooking,
  getBooking,
  markBookingNoShow,
} from "./services/bookings";

export { changeDeparture, checkIn, checkInRooms, checkOut, moveRoom } from "./services/stays";
export { nightAudit, type NightAuditCtx } from "./services/night-audit";

export {
  folioLabel,
  folioViewOf,
  getFolio,
  lockFolioToSettle,
  postFolioPayment,
  reverseFolioLine,
  type FolioLabelFacts,
} from "./services/folio";

export {
  chargeableRooms,
  lockStayInRoom,
  postRoomCharge,
  type RoomChargePosting,
  type StayInRoom,
} from "./services/room-charge";

export { changeRoomStatus, housekeepingBoard } from "./services/housekeeping";

export { listBookings, roomBoard } from "./services/board";

/** Tx-scoped, for `billing`'s folio payments and corrections (D1, D17, D18). */
export { lockOpenFolio, type FolioRow } from "./repositories/records";
export {
  addDays,
  dateOf,
  daysBetween,
  dbDate,
  localDay,
  nightsOf,
  shortDate,
  stayDates,
  wallClockOf,
  type InnDay,
  type LocalDate,
} from "./domain/dates";
export { nightDescription, roomReadyTitle } from "./domain/lines";
export {
  BOOKING_TRANSITIONS,
  canCheckIn,
  canMarkNoShow,
  canReverse,
  canStartOn,
  checkInRefusal,
  dueNights,
  firstFullNight,
  folioBalance,
  freeByNight,
  fullNights,
  isArriving,
  isDueOut,
  isFinalBooking,
  isLateArrival,
  isLiveBooking,
  isNotClosed,
  isOverdue,
  isUpcoming,
  nextBookingStatus,
  nextRoomStatus,
  overbookedNights,
  reversalRefusal,
  ROOM_TRANSITIONS,
  surnameFrom,
  surnameMatches,
  type BookingAction,
  type FolioLineFacts,
  type RoomAction,
  type StayFacts,
} from "./domain/rules";
export {
  toBookingView,
  toFolioLineView,
  toFolioView,
  toRoomView,
  type BookingRecord,
  type FolioLineRecord,
  type FolioRecord,
  type RoomRecord,
} from "./domain/view";

/** A website room request's availability hint for front desk (FEATURE-0803, EPIC-08/D10). */
export {
  requestRoomAvailability,
  type RoomRequestQuery,
  type RoomRequestVerdict,
} from "./services/request-availability";

// FEATURE-0804: `createBookingIn` and `bookingRaceRefusal`, `createBooking`'s body inside a caller's transaction (`services/bookings.ts`)

// FEATURE-0805: `publicRoomTypes`, the room types a guest may ask for (`services/public-room-types.ts`)

export type { CacheInvalidation, CachedData, Ctx, DomainError } from "../context";
