import { z } from "zod";
import { bookingStatusSchema, createBookingSchema, MAX_ROOM_GUESTS, MAX_STAY_NIGHTS } from "./inn";
import { createReservationSchema, MAX_PARTY_SIZE, reservationStatusSchema } from "./lounge";

/**
 * Website requests (EPIC-08 booking-requests spec, design.md D2 to D14): a
 * guest asks for a room or a lounge table from the public site, and front
 * desk confirms or declines it. A request holds nothing (DEC-0006). The
 * public schemas speak to the guest ("your"); the staff ones to staff.
 */

const id = z.uuid();
const when = z.iso.datetime({ offset: true });
const person = z.object({ id: z.uuid(), name: z.string() });
const version = z.int().nonnegative();
const named = z.object({ id: z.uuid(), name: z.string() });

/** How far ahead a room request may start, in days (D3, as bookings: EPIC-06/D8). */
export const MAX_ROOM_REQUEST_DAYS_AHEAD = 365;
/** How far ahead a lounge request may be, in days (D3). */
export const MAX_LOUNGE_REQUEST_DAYS_AHEAD = 90;
/** A request's note, at most (D4, `booking_request_note`). */
export const MAX_REQUEST_NOTE = 500;
/** A decline reason, at most (D13). */
export const MAX_DECLINE_REASON = 200;
/** The queue's page size, with no other (D9). */
export const REQUEST_PAGE_SIZE = 50;
/** A form token younger than this is a bot's: the answer is the silent 201 (D5). */
export const FORM_TOKEN_MIN_AGE_MS = 3_000;
/** A form token older than this has expired: `validation` on `formToken` (D5). */
export const FORM_TOKEN_MAX_AGE_MS = 2 * 60 * 60_000;

/**
 * Every message a guest or front desk reads from this module (D4, D5, D7,
 * D9, D13, D14). The public schemas and the use cases both use them, so the
 * browser's check and the server's answer agree. `{phone}` and `{limit}`
 * are filled by `callUsMessage` and `phoneLimitMessage` in the domain.
 */
export const REQUEST_MESSAGES = {
  // D4: the public forms.
  nameMissing: "Enter your name",
  nameTooLong: "Your name can be at most 100 characters",
  phone: "Enter your phone number, such as 0911 234 567 or +44 7700 900123",
  checkInMissing: "Choose your check-in date",
  checkInPast: "Check-in cannot be in the past",
  checkInTooFar: "We take requests up to a year ahead. Please call us for later dates",
  checkOutMissing: "Choose your check-out date",
  checkOutBeforeCheckIn: "Check-out must be after check-in",
  stayTooLong: "For more than 60 nights, please call us",
  guestsMissing: "Enter the number of guests",
  /** With the chosen type: "A Deluxe room takes at most 3 guests". */
  typeTooSmall: "A {type} room takes at most {max} guests",
  /** With no type: the largest type's `maxGuests`. */
  roomsTooSmall: "Our rooms take at most {max} guests. Please call us for a group",
  roomType: "Choose a room type from the list",
  dateMissing: "Choose a date",
  datePast: "Choose today or a later date",
  dateTooFar: "We take table requests up to 90 days ahead",
  timeMissing: "Choose a time, such as 20:00",
  timePast: "Choose a time later than now",
  partyMissing: "Enter the number of guests",
  partyTooLarge: "For more than 100 guests, please call us",
  section: "Choose an area from the list",
  noteTooLong: "Keep the note under 500 characters",
  formToken: "This form has expired. Reload the page and send it again.",
  received: "Request received. We will call you to confirm.",
  // D5: the limits.
  tooManyFromAddress:
    "Too many requests from this connection. Please try again later or call Flamingo.",
  phoneLimit:
    "You have sent {limit} requests in 24 hours. Please call Flamingo on {phone} instead.",
  phoneLimitNoPhone: "You have sent {limit} requests in 24 hours. Please call Flamingo instead.",
  // D7: switched off.
  closed: "Online requests are closed. Please call Flamingo on {phone}.",
  closedNoPhone: "Online requests are closed. Please call Flamingo.",
  // D9, D12 to D14: front desk.
  badCursor: "This link to a page is no longer valid",
  notFound: "No such request",
  notOpen: "This request has already been decided",
  wrongKind: "This request is of the other kind",
  noSuchBooking: "No such booking",
  noSuchReservation: "No such reservation",
  bookingNotLive: "The booking has ended",
  reservationNotLive: "The reservation has ended",
  alreadyLinked: "It is already linked to another request",
  confirmWhat: "Send the booking to save, or the one to link",
  reasonMissing: "Enter a reason for declining",
  reasonTooLong: "Keep the reason under 200 characters",
} as const;

/**
 * `details.reason` of the `conflict` answers the requests use cases give
 * (D14). The inn's and the lounge's own reasons pass through unchanged when
 * the booking or reservation is refused (D11).
 */
export const REQUEST_CONFLICT_REASONS = [
  /** Already confirmed or declined; `details.status` says which. */
  "not_open",
  /** A room request sent to `/reservation`, or the other way round. */
  "wrong_kind",
  /** The booking or reservation to link has ended. */
  "not_live",
  /** The booking or reservation is on another request; `details.requestId` names it. */
  "already_linked",
] as const;
export type RequestConflictReason = (typeof REQUEST_CONFLICT_REASONS)[number];

export const requestKindSchema = z.enum(["room", "lounge"]).meta({ id: "RequestKind" });
export type RequestKind = z.infer<typeof requestKindSchema>;

export const requestStatusSchema = z
  .enum(["open", "confirmed", "declined"])
  .meta({ id: "RequestStatus" });
export type RequestStatus = z.infer<typeof requestStatusSchema>;

// ── The phone (D4) ───────────────────────────────────────────────────────

const ETHIOPIAN_MOBILE = /^(?:\+?251|0)([79]\d{8})$/;
const INTERNATIONAL = /^\+\d{8,15}$/;

/**
 * A phone as it is stored and counted: `+` and digits (`booking_request_phone`).
 * Spaces and dashes are dropped, and an Ethiopian mobile number gets `+251`
 * in front, so `0911 234 567`, `251911234567` and `+251 911 234 567` are all
 * `+251911234567`. `null` when it is neither an Ethiopian mobile number nor
 * `+` and 8 to 15 digits (`reservationPhoneSchema`'s rule).
 */
export function normalisePhone(value: string): string | null {
  const compact = value.replace(/[\s-]/g, "");
  const ethiopian = ETHIOPIAN_MOBILE.exec(compact);
  if (ethiopian) return `+251${ethiopian[1]}`;
  return INTERNATIONAL.test(compact) ? compact : null;
}

/** The guest's phone, normalised (`normalisePhone`). */
export const publicPhoneSchema = z.string(REQUEST_MESSAGES.phone).transform((value, ctx) => {
  const phone = normalisePhone(value);
  if (phone === null) {
    ctx.addIssue({ code: "custom", message: REQUEST_MESSAGES.phone });
    return z.NEVER;
  }
  return phone;
});

// ── The public forms (D4, D5) ────────────────────────────────────────────

const guestName = z
  .string(REQUEST_MESSAGES.nameMissing)
  .trim()
  .min(1, REQUEST_MESSAGES.nameMissing)
  .max(100, REQUEST_MESSAGES.nameTooLong);
const note = z.string().trim().max(MAX_REQUEST_NOTE, REQUEST_MESSAGES.noteTooLong).optional();
/** `{issuedAt}.{mac}` from `GET /api/public/requests/token`; checked by the route (D5). */
const formToken = z
  .string(REQUEST_MESSAGES.formToken)
  .min(1, REQUEST_MESSAGES.formToken)
  .max(200, REQUEST_MESSAGES.formToken);
/** The field people never see (D5): a bot fills it, and is answered as if saved. */
const website = z.string().optional();

/** Nights from one local date to another; both "YYYY-MM-DD". */
const nightsBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/**
 * `POST /api/public/requests/room` (D4). The dates against today, the
 * guests against the type and the type itself are the use case's, against
 * the clock and the database.
 */
export const publicRoomRequestSchema = z
  .object({
    guestName,
    phone: publicPhoneSchema,
    /** The venue's local date, "YYYY-MM-DD". */
    checkInDate: z.iso.date(REQUEST_MESSAGES.checkInMissing),
    checkOutDate: z.iso.date(REQUEST_MESSAGES.checkOutMissing),
    guests: z
      .int(REQUEST_MESSAGES.guestsMissing)
      .min(1, REQUEST_MESSAGES.guestsMissing)
      .max(
        MAX_ROOM_GUESTS,
        REQUEST_MESSAGES.roomsTooSmall.replace("{max}", String(MAX_ROOM_GUESTS)),
      ),
    /** Left out for "No preference". */
    roomTypeId: z.uuid(REQUEST_MESSAGES.roomType).optional(),
    note,
    formToken,
    website,
  })
  .superRefine((value, ctx) => {
    if (value.checkOutDate <= value.checkInDate) {
      ctx.addIssue({
        code: "custom",
        path: ["checkOutDate"],
        message: REQUEST_MESSAGES.checkOutBeforeCheckIn,
      });
    } else if (nightsBetween(value.checkInDate, value.checkOutDate) > MAX_STAY_NIGHTS) {
      ctx.addIssue({
        code: "custom",
        path: ["checkOutDate"],
        message: REQUEST_MESSAGES.stayTooLong,
      });
    }
  })
  .meta({ id: "PublicRoomRequest" });
export type PublicRoomRequest = z.infer<typeof publicRoomRequestSchema>;

/**
 * `POST /api/public/requests/lounge` (D4). The date and time against now and
 * the section itself are the use case's.
 */
export const publicLoungeRequestSchema = z
  .object({
    guestName,
    phone: publicPhoneSchema,
    /** The venue's local date, "YYYY-MM-DD". */
    date: z.iso.date(REQUEST_MESSAGES.dateMissing),
    /** The venue's local time, "HH:MM". */
    time: z
      .string(REQUEST_MESSAGES.timeMissing)
      .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, REQUEST_MESSAGES.timeMissing),
    partySize: z
      .int(REQUEST_MESSAGES.partyMissing)
      .min(1, REQUEST_MESSAGES.partyMissing)
      .max(MAX_PARTY_SIZE, REQUEST_MESSAGES.partyTooLarge),
    /** Left out for "Any area". */
    sectionId: z.uuid(REQUEST_MESSAGES.section).optional(),
    note,
    formToken,
    website,
  })
  .meta({ id: "PublicLoungeRequest" });
export type PublicLoungeRequest = z.infer<typeof publicLoungeRequestSchema>;

/** `GET /api/public/requests/token` (D5). */
export const formTokenSchema = z.object({ token: z.string() }).meta({ id: "FormToken" });
export type FormTokenView = z.infer<typeof formTokenSchema>;

/**
 * Both submits' 201, whether the request was saved or silently dropped
 * (D4, D5). It carries nothing about the stored request (D6).
 */
export const requestReceivedSchema = z
  .strictObject({ message: z.string() })
  .meta({ id: "RequestReceived" });
export type RequestReceived = z.infer<typeof requestReceivedSchema>;

// ── Availability and prefill (D9, D10) ───────────────────────────────────

/** The queue's hint for an open request (D10): worked out when it is read, never stored. */
export const requestAvailabilitySchema = z
  .object({
    verdict: z.enum(["free", "not_available", "date_passed"]),
    /**
     * Room: the smallest free count over the nights of the best type.
     * Lounge: the tables left. `null` when the date has passed.
     */
    freeCount: z.int().nullable(),
    /** Room: the nights with no room free, "YYYY-MM-DD". Empty for the lounge. */
    fullNights: z.array(z.iso.date()),
  })
  .meta({ id: "RequestAvailability" });
export type RequestAvailability = z.infer<typeof requestAvailabilitySchema>;

/** The inn's `CreateBooking` fields a room request fills (D9); the room type only when chosen. */
export const roomPrefillSchema = z
  .object({
    fullName: z.string(),
    /** The name's last word, as the booking form fills it (EPIC-06/D8). */
    surname: z.string(),
    phone: z.string(),
    guests: z.int(),
    checkInDate: z.iso.date(),
    checkOutDate: z.iso.date(),
    roomTypeId: id.optional(),
    note: z.string().optional(),
  })
  .meta({ id: "RoomPrefill" });
export type RoomPrefill = z.infer<typeof roomPrefillSchema>;

/** The lounge's `CreateReservation` fields a lounge request fills (D9); the section only when chosen. */
export const reservationPrefillSchema = z
  .object({
    guestName: z.string(),
    phone: z.string(),
    partySize: z.int(),
    date: z.iso.date(),
    time: z.string(),
    /** `VenueSettings.reservationDefaultMinutes`. */
    minutes: z.int(),
    sectionId: id.optional(),
    note: z.string().optional(),
  })
  .meta({ id: "ReservationPrefill" });
export type ReservationPrefill = z.infer<typeof reservationPrefillSchema>;

// ── The request as front desk sees it (D9) ───────────────────────────────

/** A linked booking or reservation, labelled as its own module labels it. */
const linkedBooking = z.object({
  id: z.uuid(),
  status: bookingStatusSchema,
  label: z.string(),
});
const linkedReservation = z.object({
  id: z.uuid(),
  status: reservationStatusSchema,
  label: z.string(),
});

export const requestSchema = z
  .object({
    id: z.uuid(),
    kind: requestKindSchema,
    status: requestStatusSchema,
    guestName: z.string(),
    /** Normalised; front desk calls the guest. */
    phone: z.string(),
    partySize: z.int(),
    note: z.string().nullable(),
    /** A room request's fields; `null` for a lounge one. */
    room: z
      .object({
        checkInDate: z.iso.date(),
        checkOutDate: z.iso.date(),
        nights: z.int(),
        /** `null` for "No preference". */
        roomType: named.nullable(),
      })
      .nullable(),
    /** A lounge request's fields; `null` for a room one. */
    lounge: z
      .object({
        /** The venue's local date and time of `startsAt`. */
        date: z.iso.date(),
        time: z.string(),
        startsAt: when,
        /** `null` for "Any area". */
        section: named.nullable(),
      })
      .nullable(),
    createdAt: when,
    /** D3: the check-in is before today, or the start has come. */
    datePassed: z.boolean(),
    /** For an open request only (D10). */
    availability: requestAvailabilitySchema.nullable(),
    decidedBy: person.nullable(),
    decidedAt: when.nullable(),
    declineReason: z.string().nullable(),
    /** A confirmed room request's booking, with its status now. */
    booking: linkedBooking.nullable(),
    /** A confirmed lounge request's reservation, with its status now. */
    reservation: linkedReservation.nullable(),
    /** Send it back with a decision (DEC-0020). */
    version: z.int(),
  })
  .meta({ id: "BookingRequest" });
export type RequestView = z.infer<typeof requestSchema>;

/** `GET /requests/{id}`: the request, and for an open one what its form starts from (D9). */
export const requestDetailSchema = requestSchema
  .extend({
    prefill: z
      .discriminatedUnion("kind", [
        z.object({ kind: z.literal("room"), booking: roomPrefillSchema }),
        z.object({
          kind: z.literal("lounge"),
          reservation: reservationPrefillSchema,
        }),
      ])
      .nullable(),
  })
  .meta({ id: "BookingRequestDetail" });
export type RequestDetailView = z.infer<typeof requestDetailSchema>;

/** `GET /requests` (D9). `view` defaults to `open`; no `kind` is both. */
export const requestListQuerySchema = z.object({
  view: z
    .enum(["open", "confirmed", "declined"], "Choose open, confirmed or declined")
    .default("open"),
  kind: requestKindSchema.optional(),
  /** `nextCursor` of the page before; only that list's (D9). */
  cursor: z
    .string()
    .min(1, REQUEST_MESSAGES.badCursor)
    .max(500, REQUEST_MESSAGES.badCursor)
    .optional(),
});
export type RequestListQuery = z.infer<typeof requestListQuerySchema>;
export type RequestListView = RequestListQuery["view"];

export const requestListSchema = z
  .object({
    /** `open` oldest first; `confirmed` and `declined` newest decision first. 50 a page. */
    requests: z.array(requestSchema),
    nextCursor: z.string().nullable(),
    /** The open requests by kind, unpaged, for the chips. */
    counts: z.object({ room: z.int(), lounge: z.int() }),
  })
  .meta({ id: "BookingRequestList" });
export type RequestList = z.infer<typeof requestListSchema>;

// ── Deciding (D11 to D13) ────────────────────────────────────────────────

const exactlyOne =
  (save: string, link: string) => (value: Record<string, unknown>, ctx: z.RefinementCtx) => {
    const saving = value[save] !== undefined;
    const linking = value[link] !== undefined;
    if (saving === linking) {
      ctx.addIssue({
        code: "custom",
        path: [save],
        message: REQUEST_MESSAGES.confirmWhat,
      });
    }
  };

/**
 * `POST /requests/{id}/booking`: save the booking (D11) or link one made by
 * hand (D12), exactly one of them. Accepts an `Idempotency-Key`.
 */
export const confirmRoomRequestSchema = z
  .object({
    version,
    booking: createBookingSchema.optional(),
    bookingId: z.uuid(REQUEST_MESSAGES.noSuchBooking).optional(),
  })
  .superRefine(exactlyOne("booking", "bookingId"))
  .meta({ id: "ConfirmRoomRequest" });
export type ConfirmRoomRequest = z.infer<typeof confirmRoomRequestSchema>;

/**
 * `POST /requests/{id}/reservation`: save the reservation (D11) or link one
 * made by hand (D12), exactly one of them. Accepts an `Idempotency-Key`.
 */
export const confirmLoungeRequestSchema = z
  .object({
    version,
    reservation: createReservationSchema.optional(),
    reservationId: z.uuid(REQUEST_MESSAGES.noSuchReservation).optional(),
  })
  .superRefine(exactlyOne("reservation", "reservationId"))
  .meta({ id: "ConfirmLoungeRequest" });
export type ConfirmLoungeRequest = z.infer<typeof confirmLoungeRequestSchema>;

/** `POST /requests/{id}/decline` (D13). Accepts an `Idempotency-Key`. */
export const declineRequestSchema = z
  .object({
    version,
    reason: z
      .string(REQUEST_MESSAGES.reasonMissing)
      .trim()
      .min(1, REQUEST_MESSAGES.reasonMissing)
      .max(MAX_DECLINE_REASON, REQUEST_MESSAGES.reasonTooLong),
  })
  .meta({ id: "DeclineRequest" });
export type DeclineRequest = z.infer<typeof declineRequestSchema>;
