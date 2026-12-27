import type { AuditJson } from "@waldo/audit";
import type {
  AuditAction,
  BookingView,
  BookingWithContactView,
  InnConflictReason,
} from "@waldo/contracts";
import type { Db, Tx } from "@waldo/db";
import type { Ctx, DomainError } from "../../context";
import { localDay, type InnDay } from "../domain/dates";
import { toBookingView } from "../domain/view";
import type { BookingRow } from "../repositories/records";
import { innSettings, type InnSettingsRow } from "../repositories/settings";

/**
 * What every inn use case shares (EPIC-06/D3, D22 to D24). Each feature's
 * use cases are in a file of their own beside this one.
 */

/** The permissions of D22. Each use case checks its own; `inn` off refuses all of them. */
export const VIEW_ROOMS = "inn.room.view";
/** Bookings and stays, and the only one that shows the guest's phone and ID. */
export const MANAGE_BOOKINGS = "inn.booking.manage";
export const CLEAN_ROOMS = "inn.room.clean";
export const OUT_OF_ORDER = "inn.room.out-of-order";
export const MANAGE_FOLIOS = "inn.folio.manage";
export const CHARGE_TO_ROOM = "inn.folio.charge";
export const MANAGE_ROOMS = "inn.room.manage";
export const MANAGE_INN_SETTINGS = "inn.settings.manage";

export const BOOKING_NOT_FOUND: DomainError = { code: "not_found", message: "No such booking" };
export const ROOM_NOT_FOUND: DomainError = { code: "not_found", message: "No such room" };
export const ROOM_TYPE_NOT_FOUND: DomainError = {
  code: "not_found",
  message: "No such room type",
};
export const FOLIO_NOT_FOUND: DomainError = { code: "not_found", message: "No such folio" };
export const FOLIO_LINE_NOT_FOUND: DomainError = {
  code: "not_found",
  message: "No such folio line",
};

/** What staff are told for each `conflict` reason (D5 to D20); `details` add the specifics. */
export const CONFLICT_MESSAGES: Record<InnConflictReason, string> = {
  duplicate_number: "Another room has this number",
  room_has_booking: "The room has a booking",
  type_full: "The type would not have enough rooms for its bookings",
  no_room_free: "No room of this type is free on every night",
  room_out_of_order: "The room is out of order",
  room_booked: "The room is booked on one of these nights",
  checked_in: "The guest is checked in",
  not_live: "The booking has ended",
  not_checked_in: "The guest is not checked in",
  not_started: "The guest may still arrive today",
  not_arrived: "The booking is for a later date",
  stay_over: "The stay has passed: mark it no-show or cancel it",
  room_not_ready: "Room is not ready",
  balance_due: "The folio has a balance to pay",
  charge_pending: "A charge is waiting for the guest",
  folio_closed: "The folio is closed",
  not_reversible: "Only nights and room charges can be reversed",
  already_reversed: "The line has been reversed already",
  would_owe_guest: "Reversing it would leave the guest owed money",
  room_not_occupied: "No guest is checked in to that room",
  not_allowed_now: "That is not the room's next step",
  room_occupied: "The room is occupied",
};

/** A `conflict` with `details.reason` and anything else the screen shows (D5 to D20). */
export function innConflict(
  reason: InnConflictReason,
  details: Readonly<Record<string, unknown>> = {},
  message: string = CONFLICT_MESSAGES[reason],
): DomainError {
  return { code: "conflict", message, details: { reason, ...details } };
}

/** The venue's settings and D3's dates now, by `ctx.clock`. */
export async function innDayOf(
  ctx: Pick<Ctx, "clock">,
  db: Db | Tx,
): Promise<{ day: InnDay; settings: InnSettingsRow }> {
  const settings = await innSettings(db);
  return {
    day: localDay(ctx.clock.now(), settings.timezone, settings.checkOutTime),
    settings,
  };
}

/** The booking as this actor may see it: the phone and ID only with `inn.booking.manage` (D22). */
export function bookingViewFor(ctx: Ctx, row: BookingRow): BookingView | BookingWithContactView {
  return toBookingView(row, { contact: ctx.access.can(ctx.actor, MANAGE_BOOKINGS) });
}

/** The booking with the guest's contact, for a route only `inn.booking.manage` reaches. */
export function bookingWithContact(row: BookingRow): BookingWithContactView {
  return toBookingView(row, { contact: true });
}

// ── Signals (D23) ─────────────────────────────────────────────────────────
// Added inside the write's transaction on its success path, so a rollback
// sends nothing.

/** `room.changed` on `frontdesk` and `housekeeping`; `id` is the room, or the room type. */
export function roomChanged(ctx: Pick<Ctx, "events">, id: string): void {
  const event = { type: "room.changed", id } as const;
  ctx.events.add("frontdesk", event);
  ctx.events.add("housekeeping", event);
}

/** `booking.changed` on `frontdesk` and `housekeeping`. */
export function bookingChanged(ctx: Pick<Ctx, "events">, id: string): void {
  const event = { type: "booking.changed", id } as const;
  ctx.events.add("frontdesk", event);
  ctx.events.add("housekeeping", event);
}

/** `folio.changed` on `frontdesk`. */
export function folioChanged(ctx: Pick<Ctx, "events">, id: string): void {
  ctx.events.add("frontdesk", { type: "folio.changed", id });
}

// ── Audit (D24) ───────────────────────────────────────────────────────────
// Transactional entries (ARCH-006 §7). `idNumber` is redacted by
// `AUDIT_REDACTED_KEYS`; the phone is kept.

type InnAuditTarget =
  | { type: "room-type"; id: string; label: string }
  | { type: "room"; id: string; label: string }
  | { type: "booking"; id: string; label: string }
  | { type: "folio"; id: string; label: string }
  | { type: "settings"; id: string; label: string };

/** An inn audit entry in the change's transaction. */
export function recordInn(
  ctx: Ctx,
  tx: Tx,
  action: AuditAction,
  target: InnAuditTarget,
  before: AuditJson | null,
  after: AuditJson | null,
): Promise<void> {
  return ctx.audit.inTransaction(tx, {
    action,
    target,
    actor: { id: ctx.actor.id, label: ctx.actor.name },
    before,
    after,
    request: ctx.request,
  });
}

/** A booking's entry; the label is the guest's name, as the audit screen lists it. */
export function recordBooking(
  ctx: Ctx,
  tx: Tx,
  action: Extract<AuditAction, `booking.${string}`>,
  booking: { id: string; guestName: string },
  before: AuditJson | null,
  after: AuditJson | null,
): Promise<void> {
  const target = { type: "booking", id: booking.id, label: booking.guestName } as const;
  return recordInn(ctx, tx, action, target, before, after);
}

/** A room's entry, labelled "Room 104". */
export function recordRoom(
  ctx: Ctx,
  tx: Tx,
  action: Extract<AuditAction, `room.${string}`>,
  room: { id: string; number: string },
  before: AuditJson | null,
  after: AuditJson | null,
): Promise<void> {
  const target = { type: "room", id: room.id, label: `Room ${room.number}` } as const;
  return recordInn(ctx, tx, action, target, before, after);
}

/** A room type's entry, labelled with its name. */
export function recordRoomType(
  ctx: Ctx,
  tx: Tx,
  action: Extract<AuditAction, `room-type.${string}`>,
  roomType: { id: string; name: string },
  before: AuditJson | null,
  after: AuditJson | null,
): Promise<void> {
  const target = { type: "room-type", id: roomType.id, label: roomType.name } as const;
  return recordInn(ctx, tx, action, target, before, after);
}

/** A folio's entry (`folio.posted`, `folio.reversed`), labelled "Room 104 · Ahmed Ali". */
export function recordFolio(
  ctx: Ctx,
  tx: Tx,
  action: Extract<AuditAction, `folio.${string}`>,
  folio: { id: string; label: string },
  before: AuditJson | null,
  after: AuditJson | null,
): Promise<void> {
  const target = { type: "folio", id: folio.id, label: folio.label } as const;
  return recordInn(ctx, tx, action, target, before, after);
}
