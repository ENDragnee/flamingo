import { z } from "zod";
import { gatewayMethodSchema, paymentMethodSchema } from "./billing";
import { guestPhoneSchema } from "./charges";
import { reservationPhoneSchema } from "./lounge";
import { MAX_PRICE_SANTIM } from "./menu";

/**
 * Inn stays (EPIC-06: room-inventory, room-bookings, guest-folio and
 * housekeeping specs; design.md D3 to D25). Stays are the venue's local
 * dates, "YYYY-MM-DD", and nights are `[checkInDate, checkOutDate)`. Money is
 * integer santim (DEC-0021). The guest's phone and ID are only in the views
 * `inn.booking.manage` reads (D22): every other view leaves them out.
 */

const id = z.uuid();
const when = z.iso.datetime({ offset: true });
const person = z.object({ id: z.uuid(), name: z.string() });
const version = z.int().nonnegative();
const santim = z.int();
/** A local date, "YYYY-MM-DD". */
const localDate = z.iso.date("Choose a date");
const reason = (message: string) => z.string().trim().min(1, message).max(200);
const named = z.object({ id: z.uuid(), name: z.string() });
const roomRef = z.object({ id: z.uuid(), number: z.string() });

/** The most nights one booking may hold (D8, `booking_length`). */
export const MAX_STAY_NIGHTS = 60;
/** How far ahead a booking may start, in days (D8). */
export const MAX_BOOKING_DAYS_AHEAD = 365;
/** The most guests a room type may sleep (D4, `booking_guests`). */
export const MAX_ROOM_GUESTS = 20;
/** The check-in and check-out times' defaults (D3; `VenueSettings`). */
export const DEFAULT_CHECK_IN_TIME = "14:00";
export const DEFAULT_CHECK_OUT_TIME = "11:00";

/**
 * `details.reason` of the `conflict` answers the inn use cases give, so the
 * screen can show the right message and offer (D5 to D20).
 */
export const INN_CONFLICT_REASONS = [
  /** Another live room has this number (D5, `room_number_live`). */
  "duplicate_number",
  /** The room has a live booking that has not ended; `details.bookings` lists them (D5). */
  "room_has_booking",
  /** The room's type would be left with fewer rooms than bookings; `details.night` (D5). */
  "type_full",
  /** Every room of the type is booked on `details.nights` (D7). */
  "no_room_free",
  /** The room is out of order; `details.note` (D7, D11). */
  "room_out_of_order",
  /**
   * Another live booking holds the room on one of the nights; `details.clash`
   * names it, and a departure change adds `details.moveTo` (D7, D14).
   */
  "room_booked",
  /** A checked-in booking's dates, type or room change only by departure or move (D9); cancel is before check-in (D10). */
  "checked_in",
  /** The booking is checked out, cancelled or a no-show (D9). */
  "not_live",
  /** Departure, move and check-out are for a checked-in booking. */
  "not_checked_in",
  /** A no-show can be marked only once the arrival date has passed (D10). */
  "not_started",
  /** The booking is for a later date (D11). */
  "not_arrived",
  /** The booking's stay has passed: mark it no-show or cancel it (D11). */
  "stay_over",
  /** The room is not ready; `details.status` (D11, D15). */
  "room_not_ready",
  /** The folio still has a balance; `details.balance` (D13). */
  "balance_due",
  /** A gateway charge waits on the folio or the bill part (D13, D17, D19). */
  "charge_pending",
  /** The folio is closed (D17, D18). */
  "folio_closed",
  /** Only night and room charge lines are reversed (D18). */
  "not_reversible",
  /** The line has been reversed already (D18). */
  "already_reversed",
  /** The reversal would leave the folio owing the guest money (D18). */
  "would_owe_guest",
  /** The room has no checked-in stay with an open folio (D19). */
  "room_not_occupied",
  /** That cleaning step is not the next one (D20). */
  "not_allowed_now",
  /** An occupied room cannot be marked out of order (D20). */
  "room_occupied",
] as const;
export type InnConflictReason = (typeof INN_CONFLICT_REASONS)[number];

// ── States (D2) ───────────────────────────────────────────────────────────

export const roomStatusSchema = z
  .enum(["ready", "occupied", "dirty", "cleaning", "out_of_order"])
  .meta({ id: "RoomStatus" });
export type RoomStatus = z.infer<typeof roomStatusSchema>;

export const bookingStatusSchema = z
  .enum(["booked", "checked_in", "checked_out", "cancelled", "no_show"])
  .meta({ id: "BookingStatus" });
export type BookingStatus = z.infer<typeof bookingStatusSchema>;

export const folioStatusSchema = z.enum(["open", "closed"]).meta({ id: "FolioStatus" });
export type FolioStatus = z.infer<typeof folioStatusSchema>;

export const folioLineKindSchema = z
  .enum(["night", "room_charge", "payment", "reversal"])
  .meta({ id: "FolioLineKind" });
export type FolioLineKind = z.infer<typeof folioLineKindSchema>;

/** The guest's ID document, taken at check-in (D11). */
export const idDocumentTypeSchema = z
  .enum(["national_id", "passport", "driving_licence", "other"], {
    error: "Choose the ID document",
  })
  .meta({ id: "IdDocumentType" });
export type IdDocumentType = z.infer<typeof idDocumentTypeSchema>;

const idNumber = z
  .string()
  .trim()
  .min(1, "Enter the ID number")
  .max(50, "Enter a shorter ID number");

// ── Room types and rooms (D4, D5) ─────────────────────────────────────────

export const roomTypeSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    maxGuests: z.int(),
    /** Santim per night; read when a night is posted (DEC-0007). */
    nightlyRate: santim,
    description: z.string().nullable(),
    /** Live rooms of this type, out of order included. */
    rooms: z.int(),
    version: z.int(),
  })
  .meta({ id: "RoomType" });
export type RoomTypeView = z.infer<typeof roomTypeSchema>;

const roomTypeFields = {
  name: z.string().trim().min(1, "Enter the type's name").max(60, "Enter a shorter name"),
  maxGuests: z
    .int("Enter a whole number of guests")
    .min(1, "A room sleeps at least one guest")
    .max(MAX_ROOM_GUESTS, "A room sleeps at most 20 guests"),
  nightlyRate: z
    .int("Enter the rate in whole santim")
    .min(100, "Enter a rate of at least 1 ETB")
    .max(MAX_PRICE_SANTIM, "Enter a smaller rate"),
  description: z.string().trim().max(500).optional(),
};

/** `POST /inn/room-types` (D4). */
export const createRoomTypeSchema = z.object(roomTypeFields).meta({ id: "CreateRoomType" });
export type CreateRoomType = z.infer<typeof createRoomTypeSchema>;

/** `PATCH /inn/room-types/{id}`, version-checked (DEC-0020). */
export const updateRoomTypeSchema = z
  .object({ ...roomTypeFields, version })
  .meta({ id: "UpdateRoomType" });
export type UpdateRoomType = z.infer<typeof updateRoomTypeSchema>;

/** A room as admin's rooms screen shows it (D5). */
export const roomSchema = z
  .object({
    id: z.uuid(),
    number: z.string(),
    floor: z.int(),
    roomType: named,
    status: roomStatusSchema,
    outOfOrderNote: z.string().nullable(),
    version: z.int(),
  })
  .meta({ id: "Room" });
export type RoomView = z.infer<typeof roomSchema>;

const roomFields = {
  number: z.string().trim().min(1, "Enter the room number").max(10, "Enter a shorter number"),
  floor: z.int("Enter a whole floor number").min(0).max(99),
  roomTypeId: id,
};

/** `POST /inn/rooms`; a new room is ready (D5). */
export const createRoomSchema = z.object(roomFields).meta({ id: "CreateRoom" });
export type CreateRoom = z.infer<typeof createRoomSchema>;

/** `PATCH /inn/rooms/{id}`, version-checked (D5). */
export const updateRoomSchema = z.object({ ...roomFields, version }).meta({ id: "UpdateRoom" });
export type UpdateRoom = z.infer<typeof updateRoomSchema>;

/** `DELETE /inn/rooms/{id}` sends the version it removes (D5). */
export const removeRoomSchema = z.object({ version }).meta({ id: "RemoveRoom" });
export type RemoveRoom = z.infer<typeof removeRoomSchema>;

// ── Settings (D6) ─────────────────────────────────────────────────────────

const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Enter a time such as 14:00");

export const innSettingsSchema = z
  .object({
    /** Local "HH:MM". Shown, not enforced (D3). */
    checkInTime: z.string(),
    /** Local "HH:MM"; the night in progress turns at this time (D3). */
    checkOutTime: z.string(),
    timezone: z.string(),
    version: z.int(),
  })
  .meta({ id: "InnSettings" });
export type InnSettingsView = z.infer<typeof innSettingsSchema>;

/** `PATCH /inn/settings`, version-checked on `VenueSettings` (D6). */
export const updateInnSettingsSchema = z
  .object({ checkInTime: time, checkOutTime: time, version })
  .meta({ id: "UpdateInnSettings" });
export type UpdateInnSettings = z.infer<typeof updateInnSettingsSchema>;

// ── Availability (D7) ─────────────────────────────────────────────────────

/** `GET /inn/availability?from=&to=&roomTypeId=`: the nights `[from, to)`. */
export const availabilityQuerySchema = z
  .object({ from: localDate, to: localDate, roomTypeId: id.optional() })
  .refine((value) => value.to > value.from, {
    path: ["to"],
    message: "Choose a check-out date after the check-in date",
  });
export type AvailabilityQuery = z.infer<typeof availabilityQuerySchema>;

export const availabilitySchema = z
  .object({
    from: localDate,
    to: localDate,
    types: z.array(
      z.object({
        roomType: named,
        maxGuests: z.int(),
        nightlyRate: santim,
        /** Live rooms that are not out of order. */
        capacity: z.int(),
        /** Each night of the range with the rooms of the type still free then. */
        nights: z.array(z.object({ date: localDate, free: z.int() })),
        /** The rooms of the type free for every night of the range. */
        freeRooms: z.array(roomRef.extend({ status: roomStatusSchema })),
      }),
    ),
  })
  .meta({ id: "Availability" });
export type AvailabilityView = z.infer<typeof availabilitySchema>;

/** The booking that holds a room on a clashing night, in `details.clash` (D5, D7). */
export const bookingClashSchema = z
  .object({ id: z.uuid(), guestName: z.string(), checkInDate: localDate, checkOutDate: localDate })
  .meta({ id: "BookingClash" });
export type BookingClash = z.infer<typeof bookingClashSchema>;

// ── The booking (D8, D9, D21, D22) ────────────────────────────────────────

/** The guest as every booking view shows them: no phone, no ID (D22). */
const guestSchema = z.object({ id: z.uuid(), fullName: z.string(), surname: z.string() });

/**
 * A booking without the guest's contact: the room board's and the folio's
 * (D21, D22). `booking.manage`'s routes answer `bookingWithContactSchema`.
 */
export const bookingSchema = z
  .object({
    id: z.uuid(),
    guest: guestSchema,
    guests: z.int(),
    checkInDate: localDate,
    checkOutDate: localDate,
    /** `checkOutDate - checkInDate`. */
    nights: z.int(),
    /** The type booked: the rate's, which a move may keep (D15). */
    roomType: named,
    /** `null` until a room is assigned, at the latest at check-in. */
    room: roomRef.nullable(),
    status: bookingStatusSchema,
    note: z.string().nullable(),
    /** The folio once checked in (D11). */
    folioId: z.uuid().nullable(),
    createdBy: person,
    createdAt: when,
    checkedInAt: when.nullable(),
    checkedOutAt: when.nullable(),
    /** When it was cancelled or marked no-show. */
    endedAt: when.nullable(),
    /** Send it back with a change (DEC-0020). */
    version: z.int(),
  })
  .meta({ id: "Booking" });
export type BookingView = z.infer<typeof bookingSchema>;

/** A booking with the guest's phone and ID, for `inn.booking.manage` only (D22). */
export const bookingWithContactSchema = bookingSchema
  .extend({
    guest: guestSchema.extend({
      phone: z.string(),
      idDocumentType: idDocumentTypeSchema.nullable(),
      idNumber: z.string().nullable(),
    }),
  })
  .meta({ id: "BookingWithContact" });
export type BookingWithContactView = z.infer<typeof bookingWithContactSchema>;

const guestFields = {
  fullName: z.string().trim().min(1, "Enter the guest's name").max(100),
  /** What charge to room checks (D19); the form fills it with the name's last word. */
  surname: z.string().trim().min(1, "Enter the guest's surname").max(60),
  phone: reservationPhoneSchema,
};

const stayFields = {
  guests: z
    .int("Enter a whole number of guests")
    .min(1, "A booking has at least one guest")
    .max(MAX_ROOM_GUESTS, "A booking has at most 20 guests"),
  checkInDate: localDate,
  checkOutDate: localDate,
  /** "Any {type}": the room is chosen at check-in (D8). */
  roomTypeId: id.optional(),
  /** A specific room; the booking takes its type. */
  roomId: id.optional(),
  note: z.string().trim().max(500).optional(),
};

/**
 * Exactly one of `roomTypeId` and `roomId`, and a check-out after the
 * check-in at most 60 nights later (D8). The dates against today, and the
 * guests against the type, are the use case's.
 */
const stayRules = (
  value: {
    checkInDate: string;
    checkOutDate: string;
    roomTypeId?: string | undefined;
    roomId?: string | undefined;
  },
  ctx: z.RefinementCtx,
) => {
  if (value.roomTypeId !== undefined && value.roomId !== undefined) {
    ctx.addIssue({
      code: "custom",
      path: ["roomId"],
      message: "Choose a room type or a room, not both",
    });
  }
  if (value.roomTypeId === undefined && value.roomId === undefined) {
    ctx.addIssue({ code: "custom", path: ["roomTypeId"], message: "Choose a room type or a room" });
  }
  if (value.checkOutDate <= value.checkInDate) {
    ctx.addIssue({
      code: "custom",
      path: ["checkOutDate"],
      message: "Choose a check-out date after the check-in date",
    });
  } else if (nightsBetween(value.checkInDate, value.checkOutDate) > MAX_STAY_NIGHTS) {
    ctx.addIssue({
      code: "custom",
      path: ["checkOutDate"],
      message: "A booking is at most 60 nights",
    });
  }
};

/** Nights from one local date to another; both "YYYY-MM-DD". */
export function nightsBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** `POST /inn/bookings` (D8). Accepts an `Idempotency-Key`. */
export const createBookingSchema = z
  .object({ ...guestFields, ...stayFields })
  .superRefine(stayRules)
  .meta({ id: "CreateBooking" });
export type CreateBooking = z.infer<typeof createBookingSchema>;

/**
 * `PATCH /inn/bookings/{id}`: the whole booking with its version (D9). Once
 * checked in, only the guest's name, surname, phone and ID may differ.
 */
export const updateBookingSchema = z
  .object({
    ...guestFields,
    ...stayFields,
    /** Both or neither; a correction after check-in. */
    idDocumentType: idDocumentTypeSchema.optional(),
    idNumber: idNumber.optional(),
    version,
  })
  .superRefine((value, ctx) => {
    stayRules(value, ctx);
    if ((value.idDocumentType === undefined) !== (value.idNumber === undefined)) {
      ctx.addIssue({
        code: "custom",
        path: [value.idNumber === undefined ? "idNumber" : "idDocumentType"],
        message: "Enter the ID document and its number together",
      });
    }
  })
  .meta({ id: "UpdateBooking" });
export type UpdateBooking = z.infer<typeof updateBookingSchema>;

/** `POST /inn/bookings/{id}/cancel`. The note is kept in the audit entry (D10). */
export const cancelBookingSchema = z
  .object({ note: z.string().trim().max(500).optional() })
  .meta({ id: "CancelBooking" });
export type CancelBooking = z.infer<typeof cancelBookingSchema>;

// ── Stays (D11, D13 to D15) ───────────────────────────────────────────────

/** `POST /inn/bookings/{id}/check-in` (D11). Accepts an `Idempotency-Key`. */
export const checkInSchema = z
  .object({ roomId: id, idDocumentType: idDocumentTypeSchema, idNumber, version })
  .meta({ id: "CheckIn" });
export type CheckIn = z.infer<typeof checkInSchema>;

/** A room a booking can be checked into, from `GET /inn/bookings/{id}/rooms` (D11). */
export const checkInRoomSchema = z
  .object({
    id: z.uuid(),
    number: z.string(),
    floor: z.int(),
    status: roomStatusSchema,
    /** The room this booking was booked for. */
    booked: z.boolean(),
  })
  .meta({ id: "CheckInRoom" });
export type CheckInRoom = z.infer<typeof checkInRoomSchema>;

/** `POST /inn/bookings/{id}/check-out` (D13). Accepts an `Idempotency-Key`. */
export const checkOutSchema = z.object({ version }).meta({ id: "CheckOut" });
export type CheckOut = z.infer<typeof checkOutSchema>;

/** `POST /inn/bookings/{id}/departure`: extend or shorten a stay (D14). */
export const changeDepartureSchema = z
  .object({ checkOutDate: localDate, version })
  .meta({ id: "ChangeDeparture" });
export type ChangeDeparture = z.infer<typeof changeDepartureSchema>;

/** A ready room a stay could move to, in a `room_booked` departure answer's `details.moveTo` (D14). */
export const moveOfferSchema = z
  .object({ id: z.uuid(), number: z.string(), roomType: named })
  .meta({ id: "MoveOffer" });
export type MoveOffer = z.infer<typeof moveOfferSchema>;

/**
 * `POST /inn/bookings/{id}/move` (D15). `rate` matters only for a room of
 * another type: `keep` posts later nights at the booked type's rate, `new`
 * at the new room's. `checkOutDate` takes a departure change along (D14's
 * offered move).
 */
export const moveRoomSchema = z
  .object({
    roomId: id,
    rate: z.enum(["keep", "new"]).default("keep"),
    reason: z.string().trim().max(200).optional(),
    checkOutDate: localDate.optional(),
    version,
  })
  .meta({ id: "MoveRoom" });
export type MoveRoom = z.infer<typeof moveRoomSchema>;

// ── The folio (D16 to D18) ────────────────────────────────────────────────

export const folioLineSchema = z
  .object({
    id: z.uuid(),
    kind: folioLineKindSchema,
    /** "Night of 12 Dec · Deluxe Double", "T2 · part 1 of 2", "Cash". */
    description: z.string(),
    /** Signed santim: charges positive, payments negative. */
    amount: santim,
    /** The night a night line covers. */
    nightDate: localDate.nullable(),
    paymentId: z.uuid().nullable(),
    /**
     * Its payment's reference: the provider's, the POS approval code or the
     * typed one (D17). `null` for cash and for a line that is no payment.
     */
    reference: z.string().nullable(),
    /** The line a reversal cancels. */
    reversesId: z.uuid().nullable(),
    /** A reversal's reason. */
    reason: z.string().nullable(),
    /** `null` for a night the night audit posted ("Night audit"). */
    postedBy: person.nullable(),
    postedAt: when,
    /** A reversal line points at this one. */
    reversed: z.boolean(),
  })
  .meta({ id: "FolioLine" });
export type FolioLineView = z.infer<typeof folioLineSchema>;

/** `GET /inn/bookings/{id}/folio` (D16): its lines in the order posted, and the balance. */
export const folioSchema = z
  .object({
    id: z.uuid(),
    status: folioStatusSchema,
    openedAt: when,
    closedAt: when.nullable(),
    /** The booking, without the guest's contact. */
    booking: z.object({
      id: z.uuid(),
      guest: guestSchema,
      room: roomRef.nullable(),
      checkInDate: localDate,
      checkOutDate: localDate,
      status: bookingStatusSchema,
    }),
    lines: z.array(folioLineSchema),
    /** Σ the lines' amounts; what the guest owes. Never below zero (D17). */
    balance: santim,
    /** A gateway charge waiting on the folio (D17). */
    pendingCharge: z
      .object({ id: z.uuid(), method: paymentMethodSchema, amount: santim, expiresAt: when })
      .nullable(),
  })
  .meta({ id: "Folio" });
export type FolioView = z.infer<typeof folioSchema>;

/**
 * The answer to check-in and check-out (D11, D13): the booking, with the
 * guest's contact, and its folio, so the screen offers "Take a payment".
 */
export const staySchema = z
  .object({ booking: bookingWithContactSchema, folio: folioSchema })
  .meta({ id: "Stay" });
export type StayView = z.infer<typeof staySchema>;

const folioAmount = z
  .int("Enter the amount in whole santim")
  .positive("Enter an amount above zero")
  .max(MAX_PRICE_SANTIM, "Enter a smaller amount");
const paymentReference = z
  .string()
  .trim()
  .min(1, "Enter the reference")
  .max(100, "Enter a shorter reference");

/**
 * `POST /inn/folios/{id}/payments`: a typed folio payment, as on a bill
 * (EPIC-04/D4, D10), with the amount and no tip (D17). Accepts an
 * `Idempotency-Key`.
 */
export const folioPaymentSchema = z
  .discriminatedUnion("entry", [
    z.object({ entry: z.literal("counter"), method: z.literal("cash"), amount: folioAmount }),
    z.object({
      entry: z.literal("pos"),
      method: z.literal("card"),
      reference: paymentReference.meta({ description: "The POS approval reference" }),
      /** Needed while a provider is set for Card; then the payment is listed for review. */
      reason: reason("Say why the card is not charged through the provider").optional(),
      amount: folioAmount,
    }),
    z.object({
      entry: z.literal("manual"),
      method: z.enum(["card", "telebirr", "cbe_birr"], { error: "Choose a method" }),
      reference: paymentReference,
      reason: reason("Say why it is entered by hand"),
      amount: folioAmount,
    }),
  ])
  .meta({ id: "FolioPayment" });
export type FolioPayment = z.infer<typeof folioPaymentSchema>;

/**
 * `POST /inn/folios/{id}/charges`: a gateway charge for at most the balance
 * (D17). Telebirr and CBE Birr need the guest's phone; a card takes none.
 * Accepts an `Idempotency-Key`.
 */
export const startFolioChargeSchema = z
  .object({ method: gatewayMethodSchema, phone: guestPhoneSchema.optional(), amount: folioAmount })
  .superRefine((value, ctx) => {
    if (value.method === "card" && value.phone !== undefined) {
      ctx.addIssue({ code: "custom", path: ["phone"], message: "A card takes no phone number" });
    }
    if (value.method !== "card" && value.phone === undefined) {
      ctx.addIssue({ code: "custom", path: ["phone"], message: "Enter the guest's phone number" });
    }
  })
  .meta({ id: "StartFolioCharge" });
export type StartFolioCharge = z.infer<typeof startFolioChargeSchema>;

/** The guest's surname as staff type it to reach a room's folio (D18, D19). */
const typedSurname = z.string().trim().min(1, "Enter the guest's surname").max(60);

/**
 * `POST /inn/folios/{id}/lines/{lineId}/reverse` (D18). `moveTo` re-posts a
 * room charge on another room's folio, checked with that guest's surname.
 * Accepts an `Idempotency-Key`.
 */
export const reverseFolioLineSchema = z
  .object({
    reason: reason("Say why the line is reversed"),
    moveTo: z.object({ roomId: id, surname: typedSurname }).optional(),
  })
  .meta({ id: "ReverseFolioLine" });
export type ReverseFolioLine = z.infer<typeof reverseFolioLineSchema>;

// ── Charge to room (D19) ──────────────────────────────────────────────────

/** `GET /inn/rooms/chargeable`: rooms with a stay and an open folio, and nothing of the guest. */
export const chargeableRoomSchema = z
  .object({ roomId: z.uuid(), number: z.string() })
  .meta({ id: "ChargeableRoom" });
export type ChargeableRoom = z.infer<typeof chargeableRoomSchema>;

/**
 * `POST /bill-parts/{id}/room-charge`: the part's due, and the tip, onto the
 * room's folio. Answers the bill's payment view. Accepts an `Idempotency-Key`.
 */
export const roomChargeSchema = z
  .object({
    roomId: id,
    surname: typedSurname,
    tip: z
      .int("Enter the tip in whole santim")
      .nonnegative("The tip cannot be negative")
      .max(MAX_PRICE_SANTIM, "Enter a smaller tip")
      .optional(),
  })
  .meta({ id: "RoomCharge" });
export type RoomCharge = z.infer<typeof roomChargeSchema>;

// ── Housekeeping (D20) ────────────────────────────────────────────────────

/**
 * `POST /inn/rooms/{id}/status`. A cleaning step needs `inn.room.clean`; out
 * of order (with its note) and fixed (`out_of_order → dirty`) need
 * `inn.room.out-of-order`. `occupied` is never set here.
 */
export const changeRoomStatusSchema = z
  .object({
    to: z.enum(["cleaning", "ready", "out_of_order", "dirty"], { error: "Choose a status" }),
    /** Needed for out of order: "Plumbing: shower is leaking". */
    note: z.string().trim().min(1, "Say what is wrong").max(200).optional(),
    version,
  })
  .superRefine((value, ctx) => {
    if (value.to === "out_of_order" && value.note === undefined) {
      ctx.addIssue({ code: "custom", path: ["note"], message: "Say what is wrong" });
    }
  })
  .meta({ id: "ChangeRoomStatus" });
export type ChangeRoomStatus = z.infer<typeof changeRoomStatusSchema>;

/** A room on the housekeeping board: no guest name, phone or ID (D20). */
export const housekeepingRoomSchema = z
  .object({
    id: z.uuid(),
    number: z.string(),
    floor: z.int(),
    roomType: named,
    status: roomStatusSchema,
    outOfOrderNote: z.string().nullable(),
    /** A booking assigned to it arrives today (D3's arrivals): "Arrival today". */
    arrivalToday: z.boolean(),
    /** The last status change: when and who (first name). */
    lastChange: z.object({ at: when, by: z.string() }).nullable(),
    version: z.int(),
  })
  .meta({ id: "HousekeepingRoom" });
export type HousekeepingRoom = z.infer<typeof housekeepingRoomSchema>;

/** `GET /inn/housekeeping` (D20). */
export const housekeepingBoardSchema = z
  .object({
    today: localDate,
    /** In the order dirty, cleaning, ready, out of order, occupied; arrivals first in each. */
    groups: z.array(z.object({ status: roomStatusSchema, rooms: z.array(housekeepingRoomSchema) })),
    /** Arrivals with no room yet, per type: "2 Deluxe Double arrivals waiting for a room". */
    waiting: z.array(z.object({ roomType: named, count: z.int() })),
  })
  .meta({ id: "HousekeepingBoard" });
export type HousekeepingBoard = z.infer<typeof housekeepingBoardSchema>;

// ── The room board and the lists (D21) ────────────────────────────────────

/** A booking as the board's arrivals and departures list it: a name and no contact. */
export const boardBookingSchema = z
  .object({
    id: z.uuid(),
    guestName: z.string(),
    guests: z.int(),
    roomType: named,
    room: roomRef.nullable(),
    checkInDate: localDate,
    checkOutDate: localDate,
    status: bookingStatusSchema,
    /** An arrival whose check-in date is before today. */
    late: z.boolean(),
    /** Booked, and its stay has passed: mark it no-show or cancel it (D10). */
    notClosed: z.boolean(),
    /** Due out today or earlier. */
    dueOut: z.boolean(),
    /** Still in after the check-out time on the departure date. */
    overdue: z.boolean(),
  })
  .meta({ id: "BoardBooking" });
export type BoardBooking = z.infer<typeof boardBookingSchema>;

export const boardRoomSchema = z
  .object({
    id: z.uuid(),
    number: z.string(),
    floor: z.int(),
    roomType: named,
    status: roomStatusSchema,
    outOfOrderNote: z.string().nullable(),
    /** The checked-in stay in the room. */
    stay: z
      .object({
        bookingId: z.uuid(),
        guestName: z.string(),
        checkOutDate: localDate,
        dueOut: z.boolean(),
        overdue: z.boolean(),
        /** Only for an actor holding `inn.folio.manage`. */
        balance: santim.optional(),
      })
      .nullable(),
    /** The booking assigned to the room that arrives today. */
    arrival: z.object({ bookingId: z.uuid(), guestName: z.string(), late: z.boolean() }).nullable(),
    version: z.int(),
  })
  .meta({ id: "BoardRoom" });
export type BoardRoom = z.infer<typeof boardRoomSchema>;

/** `GET /inn/board` (D21). */
export const roomBoardSchema = z
  .object({
    /** D3's dates, which every mark on the board is in terms of. */
    today: localDate,
    currentNight: localDate,
    checkInTime: z.string(),
    checkOutTime: z.string(),
    counts: z.object({
      inHouse: z.int(),
      arrivals: z.int(),
      dueOut: z.int(),
      needsCleaning: z.int(),
      outOfOrder: z.int(),
      vacantReady: z.int(),
    }),
    rooms: z.array(boardRoomSchema),
    /** Arrivals, by-type ones and those not closed included. */
    arrivals: z.array(boardBookingSchema),
    departures: z.array(boardBookingSchema),
    /** The nights of the next 30 days a type has more bookings than rooms (D7, D20). */
    overbooked: z.array(
      z.object({
        roomType: named,
        nights: z.array(z.object({ date: localDate, over: z.int() })),
      }),
    ),
  })
  .meta({ id: "RoomBoard" });
export type RoomBoardView = z.infer<typeof roomBoardSchema>;

export const bookingListViewSchema = z
  .enum(["arrivals", "in_house", "departures", "upcoming", "past"])
  .meta({ id: "BookingListView" });
export type BookingListView = z.infer<typeof bookingListViewSchema>;

/** `GET /inn/bookings?view=&q=&cursor=` (D21). */
export const bookingListQuerySchema = z.object({
  view: bookingListViewSchema.default("arrivals"),
  /** Matches the guest's name, surname or phone, or the room number. */
  q: z.string().trim().max(100).optional(),
  /** `past` only: the `nextCursor` of the page before. */
  cursor: z.string().optional(),
});
export type BookingListQuery = z.infer<typeof bookingListQuerySchema>;

/** A row of the Bookings screen, with the guest's phone (`inn.booking.manage`). */
export const bookingListEntrySchema = boardBookingSchema
  .extend({
    phone: z.string(),
    /** The folio's balance once checked in. */
    balance: santim.nullable(),
    endedAt: when.nullable(),
  })
  .meta({ id: "BookingListEntry" });
export type BookingListEntry = z.infer<typeof bookingListEntrySchema>;

export const bookingListSchema = z
  .object({
    view: bookingListViewSchema,
    bookings: z.array(bookingListEntrySchema),
    /** `past` is 50 a page, newest end first; `null` on the last page. */
    nextCursor: z.string().nullable(),
  })
  .meta({ id: "BookingList" });
export type BookingList = z.infer<typeof bookingListSchema>;
