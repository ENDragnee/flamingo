/**
 * The `requests` module (EPIC-08/D1): website requests for a room or a
 * lounge table, from the public form to front desk's decision. It owns
 * `BookingRequest`. Its use cases arrive feature by feature, each from its
 * own file in `services/`, with one export line here. It calls `inn`,
 * `lounge`, `venue`, `settings` and `staff` through their `index.ts`; no
 * module imports `requests`.
 */
// FEATURE-0802: the request forms (`services/submit.ts`)
export {
  REQUEST_RECEIVED,
  submitLoungeRequest,
  submitRoomRequest,
  type SubmittedForm,
} from "./services/submit";

/** The queue, one request and decline (FEATURE-0803; D9, D10, D13). */
export { getRequest, listRequests } from "./services/queue";
export { declineRequest } from "./services/decline";

export { confirmLoungeRequest, confirmRoomRequest } from "./services/confirm"; // FEATURE-0804: confirm by saving or linking

/** Shared by the lanes' use cases and by the app's wiring (D8, D14 to D16). */
export {
  alreadyLinked,
  BAD_CURSOR,
  BOOK_RESERVATIONS,
  dismissRequestNotices,
  fieldRefusal,
  HANDLE_REQUESTS,
  MANAGE_BOOKINGS,
  noSuchLink,
  notifyNewRequest,
  notLive,
  notOpen,
  recordRequest,
  REQUEST_NOT_FOUND,
  requestChanged,
  requestConflict,
  requestNotices,
  requestNotifier,
  settingsOf,
  sitePhone,
  VIEW_REQUESTS,
  WRONG_KIND,
  type RequestGuestCtx,
} from "./services/shared";

export {
  availabilityOf,
  DATE_PASSED,
  type RoomAvailabilityVerdict,
  type TableAvailabilityVerdict,
} from "./domain/availability";
export { decodeRequestCursor, encodeRequestCursor, type RequestCursorKey } from "./domain/cursor";
export { formTokenVerdict, isHoneypotFilled, type FormTokenVerdict } from "./domain/form-token";
export {
  closedMessage,
  localStart,
  phoneLimitMessage,
  requestHref,
  requestNoticeTitle,
  roomsTooSmallMessage,
  stayRange,
  typeTooSmallMessage,
  type NoticeFacts,
} from "./domain/notice";
export {
  reservationPrefill,
  roomPrefill,
  type LoungeRequestFacts,
  type RoomRequestFacts,
} from "./domain/prefill";
export {
  datePassed,
  nextRequestStatus,
  normalisePhone,
  REQUEST_TRANSITIONS,
  todayIn,
  type DatedRequest,
  type RequestAction,
} from "./domain/request";
export {
  bookingLabel,
  reservationLabel,
  toRequestView,
  type RequestViewRecord,
} from "./domain/view";
export type { CacheInvalidation, CachedData, Ctx, DomainError } from "../context";
