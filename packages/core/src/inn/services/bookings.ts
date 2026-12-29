import {
  MAX_BOOKING_DAYS_AHEAD,
  MAX_STAY_NIGHTS,
  type AvailabilityQuery,
  type AvailabilityView,
  type BookingClash,
  type BookingWithContactView,
  type CancelBooking,
  type CreateBooking,
  type UpdateBooking,
} from "@waldo/contracts";
import type { Tx } from "@waldo/db";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { RECORD_CHANGED, withTx } from "../../transaction";
import {
  addDays,
  dateOf,
  daysBetween,
  nightsOf,
  shortDate,
  type InnDay,
  type LocalDate,
} from "../domain/dates";
import { canMarkNoShow, canStartOn, freeByNight, fullNights } from "../domain/rules";
import {
  capacityByType,
  freeRooms,
  occupancyByNight,
  roomClash,
} from "../repositories/availability";
import {
  endBookedBooking,
  insertBooking,
  listRoomTypes,
  touchLiveBooking,
  updateBookedStay,
  updateGuest,
  type GuestData,
  type GuestIdData,
  type StayData,
} from "../repositories/bookings";
import {
  findBooking,
  findRoom,
  isRoomOverlapViolation,
  lockBooking,
  lockRoom,
  lockRoomType,
  type BookingRow,
  type RoomRow,
  type RoomTypeRow,
} from "../repositories/records";
import {
  BOOKING_NOT_FOUND,
  bookingChanged,
  bookingWithContact,
  innConflict,
  innDayOf,
  MANAGE_BOOKINGS,
  recordBooking,
} from "./shared";

/**
 * Bookings (FEATURE-0603; EPIC-06/D3, D7 to D10, D23, D24): create by room
 * type or by room, availability, the whole-booking change, cancel and
 * no-show. Every use case needs `inn.booking.manage`, so every answer
 * carries the guest's phone and ID (D22).
 *
 * Locks follow D1: the room type the stay goes to, then the booking, then
 * the room. Every check runs before the first write, because a refusal
 * returned from `withTx` still commits what was written before it.
 */

const invalid = (field: string, message: string): DomainError => ({
  code: "validation",
  message: "Some fields are not valid",
  fields: [{ field, messages: [message] }],
});
const NO_SUCH_ROOM = invalid("roomId", "No such room");
const NO_SUCH_ROOM_TYPE = invalid("roomTypeId", "No such room type");

/** What create and change send about the stay (D8, D9). */
interface StayInput {
  guests: number;
  checkInDate: LocalDate;
  checkOutDate: LocalDate;
  roomTypeId?: string | undefined;
  roomId?: string | undefined;
  note?: string | undefined;
}

/** The type the stay goes to, locked, and the room when one is named. */
interface Placement {
  roomType: RoomTypeRow;
  room: RoomRow | null;
}

const noteOf = (note: string | undefined) => note?.trim() || null;
const guestOf = (input: GuestData): GuestData => ({
  fullName: input.fullName.trim(),
  surname: input.surname.trim(),
  phone: input.phone,
});

// ── Create (D8) ───────────────────────────────────────────────────────────

/**
 * `POST /inn/bookings` (D8): a new guest and a `booked` booking for "any
 * {type}" or for a room, which gives the booking its type. Refused with
 * `validation` for the dates of D3 and D8, an unknown or removed type or
 * room, or more guests than the type sleeps; then by D7's availability under
 * the type's lock. Audited as `booking.created`; signals `booking.changed`.
 */
export async function createBooking(
  ctx: Ctx,
  input: CreateBooking,
): Promise<Result<BookingWithContactView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_BOOKINGS);
  try {
    return await withTx(ctx.db, (tx) => createBookingIn(ctx, tx, input));
  } catch (error) {
    const lost = await bookingRaceRefusal(ctx, error, input);
    if (lost) return err(lost);
    throw error;
  }
}

/**
 * `createBooking`'s body inside a caller's transaction, for confirming a
 * website request (EPIC-08/D11): the same permission, checks, row, audit
 * entry and signal. A refusal writes nothing, because every check runs
 * before the insert. A lost race on the room throws out of `tx`; the caller
 * maps it with `bookingRaceRefusal` once the transaction has ended.
 */
export async function createBookingIn(
  ctx: Ctx,
  tx: Tx,
  input: CreateBooking,
): Promise<Result<BookingWithContactView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_BOOKINGS);
  const { day } = await innDayOf(ctx, tx);
  const dates = dateRefusal(input, day, true);
  if (dates) return err(dates);

  const target = await targetOf(tx, input);
  if (!target.ok) return target;
  const placement = await lockPlacement(tx, target.value);
  if (!placement.ok) return placement;
  const refused = await stayRefusal(tx, input, placement.value);
  if (refused) return err(refused);

  const created = await insertBooking(tx, {
    guest: guestOf(input),
    stay: stayOf(input, placement.value),
    createdById: ctx.actor.id,
  });
  await recordBooking(ctx, tx, "booking.created", bookingLabel(created), null, snapshot(created));
  bookingChanged(ctx, created.id);
  return ok(bookingWithContact(created));
}

/**
 * The answer to a create that lost the race for its room (D7): `room_booked`
 * with the booking the database kept, read once the aborted transaction has
 * ended. `null` for any other error, which the caller throws again.
 */
export function bookingRaceRefusal(
  ctx: Pick<Ctx, "db">,
  error: unknown,
  input: CreateBooking,
): Promise<DomainError | null> {
  return lostRace(ctx, error, input);
}

// ── Read (D21) ────────────────────────────────────────────────────────────

/** `GET /inn/bookings/{id}`: one booking, with the guest's phone and ID (D21, D22). */
export async function getBooking(
  ctx: Ctx,
  id: string,
): Promise<Result<BookingWithContactView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_BOOKINGS);
  if (!isUuid(id)) return err(BOOKING_NOT_FOUND);
  const row = await findBooking(ctx.db, id);
  return row ? ok(bookingWithContact(row)) : err(BOOKING_NOT_FOUND);
}

// ── Change (D9) ───────────────────────────────────────────────────────────

/**
 * `PATCH /inn/bookings/{id}` (D9): the whole booking with its `version`
 * (DEC-0020). A `booked` booking may change everything; when its dates,
 * type or room change, D8's validation and D7's availability run again
 * without counting the booking itself, and the past-date rule only when the
 * check-in date moves. A `checked_in` booking may change only its guest's
 * name, surname, phone and ID (`checked_in` otherwise); a final one is
 * `not_live`. An ID left out is kept. Audited as `booking.changed`.
 */
export async function changeBooking(
  ctx: Ctx,
  id: string,
  input: UpdateBooking,
): Promise<Result<BookingWithContactView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_BOOKINGS);
  if (!isUuid(id)) return err(BOOKING_NOT_FOUND);
  try {
    return await withTx(
      ctx.db,
      async (tx): Promise<Result<BookingWithContactView, DomainError>> => {
        // Read first without a lock, to find the type to lock before the
        // booking (D1); the version check after the lock catches any change.
        const seen = await findBooking(tx, id);
        if (!seen) return err(BOOKING_NOT_FOUND);
        const refusal = statusRefusal(seen);
        if (refusal) return err(refusal);
        if (seen.version !== input.version) return err(RECORD_CHANGED);
        const document = documentOf(input);

        if (seen.status === "checked_in") {
          if (checkedInStayDiffers(seen, input)) return err(innConflict("checked_in"));
          const before = await lockBooking(tx, id);
          if (before?.version !== input.version || before.status !== "checked_in") {
            return err(RECORD_CHANGED);
          }
          const touched = await touchLiveBooking(tx, id, input.version);
          if (!touched.ok) return touched;
          await updateGuest(tx, before.guestId, guestOf(input), document);
          return finishChange(ctx, tx, before);
        }

        const moves = datesDiffer(seen, input) || placementDiffers(seen, input);
        let placement: Placement | null = null;
        let roomId: string | null = null;
        if (moves) {
          const { day } = await innDayOf(ctx, tx);
          const checkInMoved = input.checkInDate !== dateOf(seen.checkInDate);
          const dates = dateRefusal(input, day, checkInMoved);
          if (dates) return err(dates);
          const target = await targetOf(tx, input);
          if (!target.ok) return target;
          const type = await lockRoomType(tx, target.value.roomTypeId);
          if (!type) return err(NO_SUCH_ROOM_TYPE);
          placement = { roomType: type, room: null };
          roomId = target.value.roomId;
        }
        const before = await lockBooking(tx, id);
        if (before?.version !== input.version || before.status !== "booked") {
          return err(RECORD_CHANGED);
        }

        let stay: StayData;
        if (placement) {
          const room = await lockTargetRoom(tx, roomId, placement.roomType);
          if (!room.ok) return room;
          placement.room = room.value;
          const refused = await stayRefusal(tx, input, placement, before.id);
          if (refused) return err(refused);
          stay = stayOf(input, placement);
        } else {
          // Same nights and place: only more guests than the type takes is
          // refused, so a type made smaller later still lets the guest's
          // details be corrected (D4).
          if (input.guests > before.guests && input.guests > before.roomType.maxGuests) {
            return err(tooManyGuests(before.roomType));
          }
          stay = {
            roomTypeId: before.roomTypeId,
            roomId: before.roomId,
            guests: input.guests,
            checkInDate: dateOf(before.checkInDate),
            checkOutDate: dateOf(before.checkOutDate),
            note: noteOf(input.note),
          };
        }
        const saved = await updateBookedStay(tx, id, input.version, stay);
        if (!saved.ok) return saved;
        await updateGuest(tx, before.guestId, guestOf(input), document);
        return finishChange(ctx, tx, before);
      },
    );
  } catch (error) {
    const lost = await lostRace(ctx, error, input, id);
    if (lost) return err(lost);
    throw error;
  }
}

async function finishChange(
  ctx: Ctx,
  tx: Tx,
  before: BookingRow,
): Promise<Result<BookingWithContactView, DomainError>> {
  const after = (await findBooking(tx, before.id))!;
  await recordBooking(
    ctx,
    tx,
    "booking.changed",
    bookingLabel(after),
    snapshot(before),
    snapshot(after),
  );
  bookingChanged(ctx, after.id);
  return ok(bookingWithContact(after));
}

// ── Cancel and no-show (D10) ──────────────────────────────────────────────

/**
 * `POST /inn/bookings/{id}/cancel` (D10): `booked → cancelled` with
 * `endedAt`, at any time before check-in; its nights are free at once. The
 * note is kept in the `booking.cancelled` entry. A checked-in booking is
 * `checked_in`, a final one `not_live`.
 */
export function cancelBooking(
  ctx: Ctx,
  id: string,
  input: CancelBooking,
): Promise<Result<BookingWithContactView, DomainError>> {
  return endBooked(ctx, id, "cancelled", noteOf(input.note));
}

/**
 * `POST /inn/bookings/{id}/no-show` (D10): `booked → no_show` with
 * `endedAt` once `today > checkInDate` by `ctx.clock`; on the arrival date
 * or before it is `not_started`. Nothing marks no-shows on its own.
 */
export function markBookingNoShow(
  ctx: Ctx,
  id: string,
): Promise<Result<BookingWithContactView, DomainError>> {
  return endBooked(ctx, id, "no_show", null);
}

async function endBooked(
  ctx: Ctx,
  id: string,
  status: "cancelled" | "no_show",
  note: string | null,
): Promise<Result<BookingWithContactView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_BOOKINGS);
  if (!isUuid(id)) return err(BOOKING_NOT_FOUND);
  return withTx(ctx.db, async (tx): Promise<Result<BookingWithContactView, DomainError>> => {
    const before = await lockBooking(tx, id);
    if (!before) return err(BOOKING_NOT_FOUND);
    const refusal = statusRefusal(before);
    if (refusal) return err(refusal);
    if (before.status === "checked_in") return err(innConflict("checked_in"));
    if (status === "no_show") {
      const { day } = await innDayOf(ctx, tx);
      const stay = {
        status: before.status,
        checkInDate: dateOf(before.checkInDate),
        checkOutDate: dateOf(before.checkOutDate),
      };
      if (!canMarkNoShow(stay, day)) return err(innConflict("not_started"));
    }

    const ended = await endBookedBooking(tx, id, status, ctx.clock.now());
    if (!ended.ok) return ended;
    const after = (await findBooking(tx, id))!;
    await recordBooking(
      ctx,
      tx,
      status === "cancelled" ? "booking.cancelled" : "booking.no-show",
      bookingLabel(after),
      snapshot(before),
      status === "cancelled" ? { status, note } : { status },
    );
    bookingChanged(ctx, id);
    return ok(bookingWithContact(after));
  });
}

// ── Availability (D7) ─────────────────────────────────────────────────────

/**
 * `GET /inn/availability?from=&to=&roomTypeId=` (D7), for the booking form:
 * per type, its capacity, the rooms still free on each night of `[from,
 * to)`, and the rooms free for every night. At most 60 nights, as a stay.
 */
export async function bookingAvailability(
  ctx: Ctx,
  query: AvailabilityQuery,
): Promise<Result<AvailabilityView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_BOOKINGS);
  const length = daysBetween(query.from, query.to);
  if (length < 1) return err(invalid("to", "Choose a check-out date after the check-in date"));
  if (length > MAX_STAY_NIGHTS) return err(invalid("to", "Choose at most 60 nights"));
  if (query.roomTypeId !== undefined && !isUuid(query.roomTypeId)) {
    return err(NO_SUCH_ROOM_TYPE);
  }

  const types = await listRoomTypes(ctx.db, query.roomTypeId);
  if (query.roomTypeId !== undefined && types.length === 0) return err(NO_SUCH_ROOM_TYPE);
  const ids = types.map((type) => type.id);
  const range = { from: query.from, to: query.to };
  const capacity = await capacityByType(ctx.db, ids);
  const occupancy = await occupancyByNight(ctx.db, { roomTypeIds: ids, ...range });
  const rooms = await freeRooms(ctx.db, { ...range, roomTypeId: query.roomTypeId });
  const nights = nightsOf(query.from, query.to);

  return ok({
    ...range,
    types: types.map((type) => ({
      roomType: { id: type.id, name: type.name },
      maxGuests: type.maxGuests,
      nightlyRate: type.nightlyRate,
      capacity: capacity.get(type.id) ?? 0,
      nights: freeByNight(capacity.get(type.id) ?? 0, occupancy.get(type.id) ?? new Map(), nights),
      freeRooms: rooms
        .filter((room) => room.roomType.id === type.id)
        .map((room) => ({ id: room.id, number: room.number, status: room.status })),
    })),
  });
}

// ── The checks ────────────────────────────────────────────────────────────

/** Final bookings change no more (D2, D9). */
function statusRefusal(row: BookingRow): DomainError | null {
  return row.status === "booked" || row.status === "checked_in" ? null : innConflict("not_live");
}

/**
 * The dates of D3 and D8: check-out after check-in, at most 60 nights, and,
 * when the check-in date is new, not before the night in progress and at
 * most 365 days ahead.
 */
function dateRefusal(stay: StayInput, day: InnDay, checkInMoved: boolean): DomainError | null {
  const nights = daysBetween(stay.checkInDate, stay.checkOutDate);
  if (nights < 1) {
    return invalid("checkOutDate", "Choose a check-out date after the check-in date");
  }
  if (nights > MAX_STAY_NIGHTS) return invalid("checkOutDate", "A booking is at most 60 nights");
  if (!checkInMoved) return null;
  if (!canStartOn(stay.checkInDate, day)) {
    return invalid("checkInDate", "The check-in date has passed");
  }
  if (stay.checkInDate > addDays(day.today, MAX_BOOKING_DAYS_AHEAD)) {
    return invalid("checkInDate", "A booking starts at most 365 days ahead");
  }
  return null;
}

/** The type and room a stay names, read without a lock: a room's own type when it names one. */
async function targetOf(
  tx: Tx,
  stay: StayInput,
): Promise<Result<{ roomTypeId: string; roomId: string | null }, DomainError>> {
  if (stay.roomId !== undefined) {
    if (!isUuid(stay.roomId)) return err(NO_SUCH_ROOM);
    const room = await findRoom(tx, stay.roomId);
    if (!room || room.removedAt) return err(NO_SUCH_ROOM);
    return ok({ roomTypeId: room.roomTypeId, roomId: room.id });
  }
  if (stay.roomTypeId === undefined || !isUuid(stay.roomTypeId)) return err(NO_SUCH_ROOM_TYPE);
  return ok({ roomTypeId: stay.roomTypeId, roomId: null });
}

/** Locks the type, then the room (D1), for a create. */
async function lockPlacement(
  tx: Tx,
  target: { roomTypeId: string; roomId: string | null },
): Promise<Result<Placement, DomainError>> {
  const type = await lockRoomType(tx, target.roomTypeId);
  if (!type) return err(NO_SUCH_ROOM_TYPE);
  const room = await lockTargetRoom(tx, target.roomId, type);
  return room.ok ? ok({ roomType: type, room: room.value }) : room;
}

/**
 * Locks the room the stay names, after its type's lock. A room removed, or
 * given another type, since it was read is refused: the screen reloads it.
 */
async function lockTargetRoom(
  tx: Tx,
  roomId: string | null,
  type: RoomTypeRow,
): Promise<Result<RoomRow | null, DomainError>> {
  if (roomId === null) return ok(null);
  const room = await lockRoom(tx, roomId);
  if (!room || room.removedAt) return err(NO_SUCH_ROOM);
  if (room.roomTypeId !== type.id) return err(RECORD_CHANGED);
  return ok(room);
}

function tooManyGuests(type: Pick<RoomTypeRow, "name" | "maxGuests">): DomainError {
  const guests = type.maxGuests === 1 ? "1 guest" : `${type.maxGuests} guests`;
  return invalid("guests", `A ${type.name} takes at most ${guests}`);
}

/**
 * The guests against the type, then D7 under the type's lock: for a room,
 * out of order and a live booking on any night; then the type's count on
 * every night. `excludeBookingId` is the booking being changed.
 */
async function stayRefusal(
  tx: Tx,
  stay: StayInput,
  { roomType, room }: Placement,
  excludeBookingId?: string,
): Promise<DomainError | null> {
  if (stay.guests > roomType.maxGuests) return tooManyGuests(roomType);
  const range = { from: stay.checkInDate, to: stay.checkOutDate, excludeBookingId };
  if (room) {
    if (room.status === "out_of_order") {
      return innConflict(
        "room_out_of_order",
        { note: room.outOfOrderNote },
        `Room ${room.number} is out of order: ${room.outOfOrderNote ?? ""}`.trim(),
      );
    }
    const clash = await roomClash(tx, { roomId: room.id, ...range });
    if (clash) return roomBooked(room.number, clash);
  }
  const capacity = (await capacityByType(tx, [roomType.id])).get(roomType.id) ?? 0;
  const occupancy = await occupancyByNight(tx, { roomTypeIds: [roomType.id], ...range });
  const full = fullNights(
    capacity,
    occupancy.get(roomType.id) ?? new Map(),
    nightsOf(stay.checkInDate, stay.checkOutDate),
  );
  if (full.length > 0) {
    return innConflict(
      "no_room_free",
      { nights: full },
      `Every ${roomType.name} is booked on ${full.map(shortDate).join(", ")}`,
    );
  }
  return null;
}

/** `room_booked` with the clashing booking (D7, spec "Room already booked"). */
function roomBooked(number: string, clash: BookingClash): DomainError {
  return innConflict(
    "room_booked",
    { clash },
    `Room ${number} is booked for ${clash.guestName} from ${shortDate(clash.checkInDate)} to ${shortDate(clash.checkOutDate)}`,
  );
}

/**
 * Two bookings of one room saved at the same moment (D7): the database kept
 * the other one (`booking_room_no_overlap`, SQLSTATE 23P01), so read it,
 * now committed, and give the same `room_booked` answer. `null` for any
 * other error.
 */
async function lostRace(
  ctx: Pick<Ctx, "db">,
  error: unknown,
  stay: StayInput,
  excludeBookingId?: string,
): Promise<DomainError | null> {
  if (!isRoomOverlapViolation(error) || stay.roomId === undefined) return null;
  const range = { from: stay.checkInDate, to: stay.checkOutDate, excludeBookingId };
  const clash = await roomClash(ctx.db, { roomId: stay.roomId, ...range });
  const room = await findRoom(ctx.db, stay.roomId);
  if (!clash || !room) return innConflict("room_booked");
  return roomBooked(room.number, clash);
}

// ── What changed ──────────────────────────────────────────────────────────

/** The stay's dates differ from the booking's. */
function datesDiffer(row: BookingRow, input: UpdateBooking): boolean {
  return (
    input.checkInDate !== dateOf(row.checkInDate) || input.checkOutDate !== dateOf(row.checkOutDate)
  );
}

/** A booked booking's type or room differs: a room, or "any {type}" of another type. */
function placementDiffers(row: BookingRow, input: UpdateBooking): boolean {
  if (input.roomId !== undefined) return input.roomId !== row.roomId;
  return row.roomId !== null || input.roomTypeId !== row.roomTypeId;
}

/**
 * A checked-in booking's change touches more than its guest (D9): the
 * dates, the guests, the note, or the place. It always has a room, so
 * sending its room, or the type it was booked as, is no change.
 */
function checkedInStayDiffers(row: BookingRow, input: UpdateBooking): boolean {
  const place =
    input.roomId !== undefined ? input.roomId !== row.roomId : input.roomTypeId !== row.roomTypeId;
  return (
    datesDiffer(row, input) ||
    place ||
    input.guests !== row.guests ||
    noteOf(input.note) !== row.note
  );
}

/** The ID sent with a change, or `null` to keep the one on file (D9). */
function documentOf(input: UpdateBooking): GuestIdData | null {
  return input.idDocumentType !== undefined && input.idNumber !== undefined
    ? { idDocumentType: input.idDocumentType, idNumber: input.idNumber.trim() }
    : null;
}

function stayOf(stay: StayInput, placement: Placement): StayData {
  return {
    roomTypeId: placement.roomType.id,
    roomId: placement.room?.id ?? null,
    guests: stay.guests,
    checkInDate: stay.checkInDate,
    checkOutDate: stay.checkOutDate,
    note: noteOf(stay.note),
  };
}

const bookingLabel = (row: BookingRow) => ({ id: row.id, guestName: row.guest.fullName });

/** What the audit entry keeps of a booking (D24): the phone kept, `idNumber` redacted. */
function snapshot(row: BookingRow) {
  return {
    status: row.status,
    fullName: row.guest.fullName,
    surname: row.guest.surname,
    phone: row.guest.phone,
    idDocumentType: row.guest.idDocumentType,
    idNumber: row.guest.idNumber,
    guests: row.guests,
    checkInDate: dateOf(row.checkInDate),
    checkOutDate: dateOf(row.checkOutDate),
    roomTypeId: row.roomTypeId,
    roomType: row.roomType.name,
    roomId: row.roomId,
    room: row.room?.number ?? null,
    note: row.note,
  };
}
