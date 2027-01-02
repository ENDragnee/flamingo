import { z } from "zod";

/**
 * Lounge reservations (EPIC-05 lounge-reservations spec, design.md D2 to
 * D11): a guest's hold on a table or a section for a window of time. No
 * deposit and no minimum spend (DEC-0005). Times go in as the venue's local
 * date and time and come out as instants.
 */

const id = z.uuid();
const when = z.iso.datetime({ offset: true });
const person = z.object({ id: z.uuid(), name: z.string() });
const version = z.int().nonnegative();

/** A reservation's length in minutes: 30 to 720, in steps of 15 (D3, D4). */
export const RESERVATION_MIN_MINUTES = 30;
export const RESERVATION_MAX_MINUTES = 720;
export const RESERVATION_MINUTES_STEP = 15;
/** The largest party one reservation may hold (D3). */
export const MAX_PARTY_SIZE = 100;

/**
 * `details.reason` of the `conflict` answers the lounge use cases give, so
 * the screen can show the right message and confirmation (D5 to D10).
 */
export const RESERVATION_CONFLICT_REASONS = [
  /** Another live reservation on the table meets this window; `details.clash` names it. */
  "overlap",
  /** The party is larger than the table's seats; resend with `confirmOverCapacity`. */
  "over_capacity",
  /** The section's live tables are all taken then; resend with `confirmSectionFull`. */
  "section_full",
  /** Only a booked reservation can be changed, seated, cancelled or marked no-show. */
  "not_booked",
  /** Seating is open from 2 hours before the start until the end. */
  "not_seatable_now",
  /** The chosen table already has an open bill. */
  "table_has_bill",
  /** A no-show can be marked only once the start has passed. */
  "not_started",
  /** "Left without ordering" needs a bill with no round sent. */
  "bill_has_rounds",
] as const;
export type ReservationConflictReason = (typeof RESERVATION_CONFLICT_REASONS)[number];

export const reservationStatusSchema = z
  .enum(["booked", "seated", "completed", "cancelled", "no_show"])
  .meta({ id: "ReservationStatus" });
export type ReservationStatus = z.infer<typeof reservationStatusSchema>;

const minutes = z
  .int("Enter the length in whole minutes")
  .min(RESERVATION_MIN_MINUTES, "A reservation lasts at least 30 minutes")
  .max(RESERVATION_MAX_MINUTES, "A reservation lasts at most 12 hours")
  .multipleOf(RESERVATION_MINUTES_STEP, "Choose a length in steps of 15 minutes");

// ── The reservation (D2, D3, D11) ─────────────────────────────────────────

/**
 * A reservation as the Reservations screen shows it. `section` is the
 * booked section, or a table booking's table's current section; `table` is
 * the booked or seated table, `null` for a section booking not yet seated.
 */
export const reservationSchema = z
  .object({
    id: z.uuid(),
    guestName: z.string(),
    /** Only for an actor holding `lounge.reservation.contact` (D11, D12). */
    phone: z.string().optional(),
    partySize: z.int(),
    startsAt: when,
    endsAt: when,
    /** `endsAt - startsAt` in minutes. */
    minutes: z.int(),
    /** How it was booked: a table, or any table in a section (D3). */
    place: z.enum(["table", "section"]),
    section: z.object({ id: z.uuid(), name: z.string() }),
    table: z.object({ id: z.uuid(), label: z.string(), seats: z.int() }).nullable(),
    status: reservationStatusSchema,
    /** Booked and more than 30 minutes past its start (D10). */
    late: z.boolean(),
    /** Staff confirmed a party larger than the table's seats (D6). */
    overCapacityOk: z.boolean(),
    note: z.string().nullable(),
    /** The bill seating opened, for a seated or completed reservation (D8). */
    billId: z.uuid().nullable(),
    createdBy: person,
    createdAt: when,
    seatedAt: when.nullable(),
    endedAt: when.nullable(),
    /** Send it back with a change, so a change made since loading is not overwritten (DEC-0020). */
    version: z.int(),
  })
  .meta({ id: "Reservation" });
export type ReservationView = z.infer<typeof reservationSchema>;

/** The booking that clashes with a window, in an `overlap` answer's `details.clash` (D5). */
export const reservationClashSchema = z
  .object({ id: z.uuid(), guestName: z.string(), startsAt: when, endsAt: when })
  .meta({ id: "ReservationClash" });
export type ReservationClash = z.infer<typeof reservationClashSchema>;

// ── Booking and changing (D3, D6, D7) ─────────────────────────────────────

/**
 * An Ethiopian mobile number (as `guestPhoneSchema`), or an international
 * one: `+` and 8 to 15 digits. Spaces and dashes are ignored.
 */
export const reservationPhoneSchema = z
  .string()
  .transform((value) => value.replace(/[\s-]/g, ""))
  .pipe(
    z
      .string()
      .regex(
        /^(?:(?:\+?251|0)[79]\d{8}|\+\d{8,15})$/,
        "Enter the guest's phone number, such as 0911 234 567 or +44 7700 900123",
      ),
  );

const bookingFields = {
  guestName: z.string().trim().min(1, "Enter the guest's name").max(100),
  phone: reservationPhoneSchema,
  partySize: z
    .int("Enter a whole number of guests")
    .min(1, "A party has at least one guest")
    .max(MAX_PARTY_SIZE, "A party has at most 100 guests"),
  /** The venue's local date, "YYYY-MM-DD". */
  date: z.iso.date("Choose a date"),
  /** The venue's local start time, "HH:MM". */
  time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Choose a start time, such as 21:00"),
  tableId: id.optional(),
  /** "Any table in {section}": the table is chosen at seating (D3). */
  sectionId: id.optional(),
  note: z.string().trim().max(500).optional(),
  /** Book a party larger than the table's seats anyway (D6). */
  confirmOverCapacity: z.boolean().optional(),
  /** Book a section whose tables all look taken anyway (D6). */
  confirmSectionFull: z.boolean().optional(),
};

/** Exactly one of `tableId` and `sectionId` (D3). */
const onePlace = (
  value: { tableId?: string | undefined; sectionId?: string | undefined },
  ctx: z.RefinementCtx,
) => {
  if (value.tableId !== undefined && value.sectionId !== undefined) {
    ctx.addIssue({
      code: "custom",
      path: ["tableId"],
      message: "Choose a table or a section, not both",
    });
  }
  if (value.tableId === undefined && value.sectionId === undefined) {
    ctx.addIssue({ code: "custom", path: ["tableId"], message: "Choose a table or a section" });
  }
};

/**
 * `POST /reservations`. Without `minutes` it lasts the default length (D4).
 * A start more than 30 minutes ago, or a removed table or section, is the
 * use case's to refuse.
 */
export const createReservationSchema = z
  .object({ ...bookingFields, minutes: minutes.optional() })
  .superRefine(onePlace)
  .meta({ id: "CreateReservation" });
export type CreateReservation = z.infer<typeof createReservationSchema>;

/**
 * `PATCH /reservations/{id}`: a booked reservation, as the form sends it
 * whole (D7). Only the phone may be left out, by staff who are not shown it
 * (`lounge.reservation.contact`): the saved one then stays. An empty phone
 * is refused.
 */
export const updateReservationSchema = z
  .object({ ...bookingFields, phone: reservationPhoneSchema.optional(), minutes, version })
  .superRefine(onePlace)
  .meta({ id: "UpdateReservation" });
export type UpdateReservation = z.infer<typeof updateReservationSchema>;

/**
 * `GET /reservations/places`: a live section and its live tables, to book
 * "any table in {section}" or one table (D3). Nothing about bills or waiters.
 */
export const bookingSectionSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    tables: z.array(z.object({ id: z.uuid(), label: z.string(), seats: z.int() })),
  })
  .meta({ id: "BookingSection" });
export type BookingSection = z.infer<typeof bookingSectionSchema>;

// ── Seating and ending (D8 to D10) ────────────────────────────────────────

/**
 * `POST /reservations/{id}/seat`. `ownerId` names the waiter who serves a
 * table that has none assigned (D8).
 */
export const seatReservationSchema = z
  .object({
    tableId: id,
    ownerId: id.optional(),
    confirmOverCapacity: z.boolean().optional(),
  })
  .meta({ id: "SeatReservation" });
export type SeatReservation = z.infer<typeof seatReservationSchema>;

/** `GET /reservations/waiters`: an active waiter, whom seating accepts as `ownerId` (D8). */
export const servingWaiterSchema = person.meta({ id: "ServingWaiter" });
export type ServingWaiter = z.infer<typeof servingWaiterSchema>;

/** A table a reservation can be seated at, from `GET /reservations/{id}/tables` (D8). */
export const seatableTableSchema = z
  .object({
    id: z.uuid(),
    label: z.string(),
    seats: z.int(),
    section: z.object({ id: z.uuid(), name: z.string() }),
    /** The assigned waiter, who will own the bill; `null` when the seat dialog must ask. */
    waiter: person.nullable(),
    /** The table this reservation booked. */
    booked: z.boolean(),
    /** The party is larger than its seats. */
    overCapacity: z.boolean(),
  })
  .meta({ id: "SeatableTable" });
export type SeatableTable = z.infer<typeof seatableTableSchema>;

/** `POST /reservations/{id}/cancel`. The note is kept in the audit entry (D10). */
export const cancelReservationSchema = z
  .object({ note: z.string().trim().max(500).optional() })
  .meta({ id: "CancelReservation" });
export type CancelReservation = z.infer<typeof cancelReservationSchema>;

// ── The list and the board (D11) ──────────────────────────────────────────

export const reservationListViewSchema = z
  .enum(["today", "upcoming", "past"])
  .meta({ id: "ReservationListView" });
export type ReservationListView = z.infer<typeof reservationListViewSchema>;

/** `GET /reservations?view=&sectionId=`. */
export const reservationListQuerySchema = z.object({
  view: reservationListViewSchema.default("today"),
  sectionId: id.optional(),
});
export type ReservationListQuery = z.infer<typeof reservationListQuerySchema>;

/** One view of the Reservations screen, with every view's count for its chips. */
export const reservationListSchema = z
  .object({
    view: reservationListViewSchema,
    reservations: z.array(reservationSchema),
    counts: z.object({ today: z.int(), upcoming: z.int(), past: z.int() }),
  })
  .meta({ id: "ReservationList" });
export type ReservationList = z.infer<typeof reservationListSchema>;

/** A table's next booking, as the table board shows it ("Reserved 20:00"). */
export const upcomingReservationSchema = z
  .object({
    id: z.uuid(),
    guestName: z.string(),
    partySize: z.int(),
    startsAt: when,
    endsAt: when,
    late: z.boolean(),
  })
  .meta({ id: "UpcomingReservation" });
export type UpcomingReservation = z.infer<typeof upcomingReservationSchema>;

/**
 * `GET /reservations/upcoming`: for each live table with one, its next
 * booking within the next 3 hours, and for each section the count of its
 * section bookings then and when the first starts ("2 bookings at 19:00").
 */
export const upcomingReservationsSchema = z
  .object({
    tables: z.array(z.object({ tableId: z.uuid(), reservation: upcomingReservationSchema })),
    sections: z.array(z.object({ sectionId: z.uuid(), count: z.int(), firstStartsAt: when })),
  })
  .meta({ id: "UpcomingReservations" });
export type UpcomingReservations = z.infer<typeof upcomingReservationsSchema>;

// ── Settings (D4) ─────────────────────────────────────────────────────────

export const loungeSettingsSchema = z
  .object({ reservationDefaultMinutes: z.int(), version: z.int() })
  .meta({ id: "LoungeSettings" });
export type LoungeSettingsView = z.infer<typeof loungeSettingsSchema>;

/** `PATCH /lounge/settings`, version-checked on `VenueSettings` (DEC-0020). */
export const updateLoungeSettingsSchema = z
  .object({ reservationDefaultMinutes: minutes, version })
  .meta({ id: "UpdateLoungeSettings" });
export type UpdateLoungeSettings = z.infer<typeof updateLoungeSettingsSchema>;
