import {
  MAX_STAY_NIGHTS,
  type BookingWithContactView,
  type ChangeDeparture,
  type CheckIn,
  type CheckInRoom,
  type CheckOut,
  type MoveOffer,
  type MoveRoom,
  type StayView,
} from "@waldo/contracts";
import type { Tx } from "@waldo/db";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { openDayOf } from "../../settings";
import { RECORD_CHANGED, withTx } from "../../transaction";
import {
  addDays,
  dateOf,
  daysBetween,
  shortDate,
  type InnDay,
  type LocalDate,
} from "../domain/dates";
import { checkInRefusal, folioBalance, fullNights } from "../domain/rules";
import { toFolioView } from "../domain/view";
import {
  capacityByType,
  freeRooms,
  occupancyByNight,
  roomClash,
} from "../repositories/availability";
import { postDueNights } from "../repositories/nights";
import {
  findBooking,
  findFolio,
  findRoom,
  isRoomOverlapViolation,
  lockBooking,
  lockFolio,
  lockRoom,
  lockRooms,
  lockRoomTypes,
  pendingFolioCharge,
  type BookingRow,
  type FolioRow,
  type RoomRow,
} from "../repositories/records";
import { setRoomStatus } from "../repositories/room-status";
import {
  changeStay,
  closeFolio,
  lastNightPosted,
  markCheckedIn,
  markCheckedOut,
  openFolio,
  recordMove,
  setGuestId,
} from "../repositories/stays";
import {
  BOOKING_NOT_FOUND,
  bookingChanged,
  bookingWithContact,
  folioChanged,
  innConflict,
  innDayOf,
  MANAGE_BOOKINGS,
  recordBooking,
  roomChanged,
} from "./shared";

/**
 * Stays (FEATURE-0604; EPIC-06/D11, D13 to D15): check-in, check-out, the
 * departure change and room moves. Each needs `inn.booking.manage`, locks its
 * rows in D1's order, and refuses before it writes; a refusal found after a
 * write is thrown (`Refused`), so the transaction rolls back and nothing
 * stays. Nights are posted by `postDueNights` (D12).
 */

const invalid = (field: string, message: string): DomainError => ({
  code: "validation",
  message: "Some fields are not valid",
  fields: [{ field, messages: [message] }],
});
const NO_ID_NUMBER = invalid("idNumber", "Enter the ID number");
const NO_SUCH_ROOM = invalid("roomId", "Choose a room");
const SAME_ROOM = invalid("roomId", "Choose another room");

/** A refusal after a write, thrown so `withTx` rolls the write back. */
class Refused extends Error {
  constructor(readonly error: DomainError) {
    super(error.message);
  }
}

/** Throws a stale write's refusal: the rows are locked, so this is only a safety net. */
function written<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw new Refused(result.error);
  return result.value;
}

/** The folio as the stay's answer shows it, with the charge waiting on it (D16). */
async function folioViewOf(tx: Tx, folioId: string) {
  const folio = await findFolio(tx, folioId);
  if (!folio) throw new Error(`Folio ${folioId} vanished inside its own transaction`);
  return toFolioView(folio, await pendingFolioCharge(tx, folioId));
}

/** The first night still to come of a checked-in stay: the night in progress, or its first. */
function remainingFrom(row: { checkInDate: Date }, day: InnDay): LocalDate {
  const first = dateOf(row.checkInDate);
  return first > day.currentNight ? first : day.currentNight;
}

/**
 * A new departure for a checked-in stay (D14, D15): after the night in
 * progress, and at most 60 nights from the check-in date.
 */
function departureRefusal(
  checkInDate: LocalDate,
  checkOutDate: LocalDate,
  day: InnDay,
): DomainError | null {
  if (checkOutDate <= day.currentNight) {
    return invalid("checkOutDate", `Choose a date after ${shortDate(day.currentNight)}`);
  }
  if (daysBetween(checkInDate, checkOutDate) > MAX_STAY_NIGHTS) {
    return invalid("checkOutDate", `A stay is at most ${MAX_STAY_NIGHTS} nights`);
  }
  return null;
}

/** Not checked in: `not_checked_in`, or `not_live` once the booking has ended (D2). */
function notCheckedIn(row: BookingRow): DomainError {
  return innConflict(row.status === "booked" ? "not_checked_in" : "not_live");
}

/** The answer when `booking_room_no_overlap` caught a clash the pre-check missed (D7). */
async function overlapAnswer(
  ctx: Ctx,
  query: { roomId: string; from: LocalDate; to: LocalDate; bookingId: string },
): Promise<DomainError | null> {
  const clash = await roomClash(ctx.db, {
    roomId: query.roomId,
    from: query.from,
    to: query.to,
    excludeBookingId: query.bookingId,
  });
  return clash ? innConflict("room_booked", { clash }) : null;
}

// ── Check-in (D11) ────────────────────────────────────────────────────────

/**
 * The rooms of the booking's type free for the rest of its stay, ready ones
 * first, then the room it was booked for, then by number (D11). A stay that
 * has passed has none.
 */
export async function checkInRooms(
  ctx: Ctx,
  id: string,
): Promise<Result<CheckInRoom[], DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_BOOKINGS);
  if (!isUuid(id)) return err(BOOKING_NOT_FOUND);
  const row = await findBooking(ctx.db, id);
  if (!row) return err(BOOKING_NOT_FOUND);
  if (row.status !== "booked") {
    return err(innConflict(row.status === "checked_in" ? "checked_in" : "not_live"));
  }
  const { day } = await innDayOf(ctx, ctx.db);
  const from = remainingFrom(row, day);
  const to = dateOf(row.checkOutDate);
  if (from >= to) return ok([]);
  const rooms = await freeRooms(ctx.db, {
    from,
    to,
    roomTypeId: row.roomTypeId,
    excludeBookingId: row.id,
  });
  const rank = (room: { id: string; status: string }) =>
    (room.status === "ready" ? 0 : 2) + (room.id === row.roomId ? 0 : 1);
  return ok(
    rooms
      .map((room, index) => ({ room, index }))
      .toSorted((a, b) => rank(a.room) - rank(b.room) || a.index - b.index)
      .map(({ room }) => ({
        id: room.id,
        number: room.number,
        floor: room.floor,
        status: room.status,
        booked: room.id === row.roomId,
      })),
  );
}

/**
 * Checks a booked guest in (D11), in one transaction: lock the booking, then
 * the room; refuse unless D3's rule holds, the room is a live `ready` room of
 * the booking's type and it is free for every remaining night. A late
 * arrival's check-in date moves to the night in progress first. Then the
 * guest's ID, `booked → checked_in`, the room `ready → occupied` with its log
 * row, the open folio, and the due nights, the first included (D12).
 */
export async function checkIn(
  ctx: Ctx,
  id: string,
  input: CheckIn,
): Promise<Result<StayView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_BOOKINGS);
  if (!isUuid(id)) return err(BOOKING_NOT_FOUND);
  const idNumber = input.idNumber.trim();
  if (idNumber === "") return err(NO_ID_NUMBER);
  if (!isUuid(input.roomId)) return err(NO_SUCH_ROOM);

  let stay: { from: LocalDate; to: LocalDate } | null = null;
  try {
    return await withTx(ctx.db, async (tx): Promise<Result<StayView, DomainError>> => {
      const { day } = await innDayOf(ctx, tx);
      const row = await lockBooking(tx, id);
      if (!row) return err(BOOKING_NOT_FOUND);
      const stayFacts = {
        status: row.status,
        checkInDate: dateOf(row.checkInDate),
        checkOutDate: dateOf(row.checkOutDate),
      };
      const refusal = checkInRefusal(stayFacts, day);
      if (refusal) return err(innConflict(refusal));
      if (row.version !== input.version) return err(RECORD_CHANGED);

      const room = await lockRoom(tx, input.roomId);
      if (!room || room.removedAt) return err(NO_SUCH_ROOM);
      if (room.roomTypeId !== row.roomTypeId) {
        return err(invalid("roomId", `Choose a ${row.roomType.name} room`));
      }
      if (room.status !== "ready") return err(notReady(room));

      // A late arrival starts on the night in progress (spec "Late arrival").
      const from =
        day.currentNight > stayFacts.checkInDate ? day.currentNight : stayFacts.checkInDate;
      stay = { from, to: stayFacts.checkOutDate };
      const clash = await roomClash(tx, {
        roomId: room.id,
        from,
        to: stayFacts.checkOutDate,
        excludeBookingId: row.id,
      });
      if (clash) return err(innConflict("room_booked", { clash }));

      const now = ctx.clock.now();
      await setGuestId(tx, row.guestId, { idDocumentType: input.idDocumentType, idNumber });
      const after = written(
        await markCheckedIn(tx, row, {
          roomId: room.id,
          checkInDate: from,
          at: now,
          actorId: ctx.actor.id,
        }),
      );
      written(
        await setRoomStatus(tx, {
          roomId: room.id,
          from: "ready",
          to: "occupied",
          actorId: ctx.actor.id,
        }),
      );
      const folio = await openFolio(tx, row.id, now);
      const day0 = await openDayOf(tx);
      const nights = await postDueNights(
        tx,
        { bookingId: row.id, folioId: folio.id },
        {
          currentNight: day.currentNight,
          postedById: ctx.actor.id,
          businessDayId: day0?.id ?? null,
          firstNight: true,
        },
      );

      await recordBooking(
        ctx,
        tx,
        "booking.checked-in",
        { id: row.id, guestName: row.guest.fullName },
        {
          status: row.status,
          room: row.room?.number ?? null,
          checkInDate: stayFacts.checkInDate,
        },
        {
          status: after.status,
          room: room.number,
          roomId: room.id,
          checkInDate: from,
          checkOutDate: stayFacts.checkOutDate,
          idDocumentType: input.idDocumentType,
          idNumber,
          folioId: folio.id,
          nightsPosted: nights,
        },
      );
      bookingChanged(ctx, row.id);
      roomChanged(ctx, room.id);
      if (row.roomId && row.roomId !== room.id) roomChanged(ctx, row.roomId);
      folioChanged(ctx, folio.id);
      // Read again: the folio opened after the booking's update.
      const checkedIn = (await findBooking(tx, row.id)) ?? after;
      return ok({
        booking: bookingWithContact(checkedIn),
        folio: await folioViewOf(tx, folio.id),
      });
    });
  } catch (error) {
    if (error instanceof Refused) return err(error.error);
    if (!isRoomOverlapViolation(error) || !stay) throw error;
    const { from, to } = stay as { from: LocalDate; to: LocalDate };
    const answer = await overlapAnswer(ctx, { roomId: input.roomId, from, to, bookingId: id });
    if (!answer) throw error;
    return err(answer);
  }
}

function notReady(room: RoomRow): DomainError {
  return innConflict("room_not_ready", {
    status: room.status,
    ...(room.outOfOrderNote ? { note: room.outOfOrderNote } : {}),
  });
}

// ── Check-out (D13) ───────────────────────────────────────────────────────

/**
 * Checks a guest out (D13), in one transaction: lock the booking, its room,
 * then its folio; post the due nights; refuse with `balance_due` while the
 * folio owes anything and `charge_pending` while a gateway charge waits on
 * it. Then `checked_in → checked_out` (an early departure's check-out date
 * becomes the day after the last night posted), the folio closed and the
 * room `occupied → dirty`. The nights posted stay when it is refused: they
 * were due, and the balance it names includes them.
 */
export async function checkOut(
  ctx: Ctx,
  id: string,
  input: CheckOut,
): Promise<Result<StayView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_BOOKINGS);
  if (!isUuid(id)) return err(BOOKING_NOT_FOUND);
  try {
    // Wrapped, not a bare `Result`: a refusal after the nights are posted
    // still commits them and sends `folio.changed` (`withTx` drops a bare
    // refusal's hooks).
    const { result } = await withTx(
      ctx.db,
      async (tx): Promise<{ result: Result<StayView, DomainError> }> => {
        const refuse = (error: DomainError) => ({ result: err(error) });
        const { day } = await innDayOf(ctx, tx);
        const row = await lockBooking(tx, id);
        if (!row) return refuse(BOOKING_NOT_FOUND);
        if (row.status !== "checked_in") return refuse(notCheckedIn(row));
        if (row.version !== input.version) return refuse(RECORD_CHANGED);
        if (!row.roomId || !row.folio) {
          throw new Error(`Checked-in booking ${row.id} has no room or folio`);
        }
        await lockRoom(tx, row.roomId);
        const folio = await lockFolio(tx, row.folio.id);
        if (!folio || folio.status !== "open") return refuse(innConflict("folio_closed"));

        const day0 = await openDayOf(tx);
        const posted = await postDueNights(
          tx,
          { bookingId: row.id, folioId: folio.id },
          {
            currentNight: day.currentNight,
            postedById: ctx.actor.id,
            businessDayId: day0?.id ?? null,
          },
        );
        if (posted > 0) folioChanged(ctx, folio.id);
        const lines =
          posted > 0 ? ((await findFolio(tx, folio.id)) as FolioRow).lines : folio.lines;
        const balance = folioBalance(lines);
        if (balance !== 0) return refuse(innConflict("balance_due", { balance }));
        const charge = await pendingFolioCharge(tx, folio.id);
        if (charge) {
          return refuse(
            innConflict("charge_pending", {
              charge: {
                id: charge.id,
                method: charge.method,
                amount: charge.amount,
                expiresAt: charge.expiresAt.toISOString(),
              },
            }),
          );
        }

        const now = ctx.clock.now();
        const booked = dateOf(row.checkOutDate);
        const lastNight = await lastNightPosted(tx, folio.id);
        // An early departure ends the day after the last night posted (spec "Early departure").
        const checkOutDate =
          lastNight && addDays(lastNight, 1) < booked ? addDays(lastNight, 1) : booked;
        const after = written(
          await markCheckedOut(tx, row, { checkOutDate, at: now, actorId: ctx.actor.id }),
        );
        written(await closeFolio(tx, folio.id, now));
        written(
          await setRoomStatus(tx, {
            roomId: row.roomId,
            from: "occupied",
            to: "dirty",
            actorId: ctx.actor.id,
          }),
        );

        await recordBooking(
          ctx,
          tx,
          "booking.checked-out",
          { id: row.id, guestName: row.guest.fullName },
          { status: row.status, checkOutDate: booked },
          {
            status: after.status,
            room: row.room?.number ?? null,
            checkOutDate,
            folioId: folio.id,
            ...(posted > 0 && { nightsPosted: posted }),
          },
        );
        bookingChanged(ctx, row.id);
        roomChanged(ctx, row.roomId);
        folioChanged(ctx, folio.id);
        return {
          result: ok({
            booking: bookingWithContact(after),
            folio: await folioViewOf(tx, folio.id),
          }),
        };
      },
    );
    return result;
  } catch (error) {
    if (error instanceof Refused) return err(error.error);
    throw error;
  }
}

// ── The departure (D14) ───────────────────────────────────────────────────

/** The ready rooms of any type free for `[from, to)`, except `roomId`: a departure's offered move (D14). */
async function moveOffers(
  tx: Tx,
  query: { from: LocalDate; to: LocalDate; roomId: string; bookingId: string },
): Promise<MoveOffer[]> {
  const rooms = await freeRooms(tx, {
    from: query.from,
    to: query.to,
    excludeBookingId: query.bookingId,
  });
  return rooms
    .filter((room) => room.status === "ready" && room.id !== query.roomId)
    .map((room) => ({ id: room.id, number: room.number, roomType: room.roomType }));
}

/** `no_room_free` when the type has no room left on a night of `[from, to)`, else `null` (D7). */
async function typeRefusal(
  tx: Tx,
  query: { roomTypeId: string; from: LocalDate; to: LocalDate; bookingId: string },
): Promise<DomainError | null> {
  if (query.to <= query.from) return null;
  const capacity = (await capacityByType(tx, [query.roomTypeId])).get(query.roomTypeId) ?? 0;
  const occupancy = await occupancyByNight(tx, {
    roomTypeIds: [query.roomTypeId],
    from: query.from,
    to: query.to,
    excludeBookingId: query.bookingId,
  });
  const nights = occupancy.get(query.roomTypeId) ?? new Map<LocalDate, number>();
  const full = fullNights(capacity, nights, [...nights.keys()]);
  return full.length === 0 ? null : innConflict("no_room_free", { nights: full });
}

/**
 * Moves a checked-in stay's departure (D14). Later: under the room type's
 * lock, the room must be free for the extra nights (else `room_booked` with
 * the clash and `moveTo`, the ready rooms free for the rest of the longer
 * stay) and its type must have a room left on them. Earlier: the nights
 * after it are freed; none of them has been posted, since the new date is
 * after the night in progress. Nights due now are posted (an overdue stay
 * extended into the night in progress).
 */
export async function changeDeparture(
  ctx: Ctx,
  id: string,
  input: ChangeDeparture,
): Promise<Result<BookingWithContactView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_BOOKINGS);
  if (!isUuid(id)) return err(BOOKING_NOT_FOUND);
  const seen = await findBooking(ctx.db, id);
  if (!seen) return err(BOOKING_NOT_FOUND);
  let extra: { roomId: string; from: LocalDate; to: LocalDate } | null = null;
  try {
    return await withTx(
      ctx.db,
      async (tx): Promise<Result<BookingWithContactView, DomainError>> => {
        const { day } = await innDayOf(ctx, tx);
        // D1: the room type before the booking. A move in between changes the version.
        const typeId = seen.room?.roomTypeId ?? seen.roomTypeId;
        await lockRoomTypes(tx, [typeId]);
        const row = await lockBooking(tx, id);
        if (!row) return err(BOOKING_NOT_FOUND);
        if (row.status !== "checked_in") return err(notCheckedIn(row));
        if (row.version !== input.version) return err(RECORD_CHANGED);
        if (!row.roomId || !row.room || !row.folio) {
          throw new Error(`Checked-in booking ${row.id} has no room or folio`);
        }
        if (row.room.roomTypeId !== typeId) return err(RECORD_CHANGED);

        const checkInDate = dateOf(row.checkInDate);
        const before = dateOf(row.checkOutDate);
        const checkOutDate = input.checkOutDate;
        const refusal = departureRefusal(checkInDate, checkOutDate, day);
        if (refusal) return err(refusal);
        if (checkOutDate === before) return ok(bookingWithContact(row));

        if (checkOutDate > before) {
          extra = { roomId: row.roomId, from: before, to: checkOutDate };
          const clash = await roomClash(tx, {
            roomId: row.roomId,
            from: before,
            to: checkOutDate,
            excludeBookingId: row.id,
          });
          if (clash) {
            const moveTo = await moveOffers(tx, {
              from: remainingFrom(row, day),
              to: checkOutDate,
              roomId: row.roomId,
              bookingId: row.id,
            });
            return err(innConflict("room_booked", { clash, moveTo }));
          }
          const full = await typeRefusal(tx, {
            roomTypeId: typeId,
            from: before,
            to: checkOutDate,
            bookingId: row.id,
          });
          if (full) return err(full);
        }

        const after = written(await changeStay(tx, row, { checkOutDate }));
        const day0 = await openDayOf(tx);
        const posted = await postDueNights(
          tx,
          { bookingId: row.id, folioId: row.folio.id },
          {
            currentNight: day.currentNight,
            postedById: ctx.actor.id,
            businessDayId: day0?.id ?? null,
          },
        );
        await recordBooking(
          ctx,
          tx,
          "booking.departure-changed",
          { id: row.id, guestName: row.guest.fullName },
          { checkOutDate: before },
          { checkOutDate, ...(posted > 0 && { nightsPosted: posted }) },
        );
        bookingChanged(ctx, row.id);
        if (posted > 0) folioChanged(ctx, row.folio.id);
        return ok(bookingWithContact(after));
      },
    );
  } catch (error) {
    if (error instanceof Refused) return err(error.error);
    if (!isRoomOverlapViolation(error) || !extra) throw error;
    const { roomId, from, to } = extra as { roomId: string; from: LocalDate; to: LocalDate };
    const answer = await overlapAnswer(ctx, { roomId, from, to, bookingId: id });
    if (!answer) throw error;
    return err(answer);
  }
}

// ── Moves (D15) ───────────────────────────────────────────────────────────

/**
 * Moves a checked-in guest to another live `ready` room free for every
 * remaining night, to `input.checkOutDate` when the move comes with a
 * departure change (D14, D15). In one transaction: lock both room types, the
 * booking, then both rooms (D1); the clash and the new type's count for the
 * nights it gains; the booking's room (and, with `rate: "new"`, its type,
 * so later nights post at the new room's rate); the old room `occupied →
 * dirty` and the new one `ready → occupied`, with their log rows; and the
 * `RoomMove` row. The folio stays as it is.
 */
export async function moveRoom(
  ctx: Ctx,
  id: string,
  input: MoveRoom,
): Promise<Result<BookingWithContactView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_BOOKINGS);
  if (!isUuid(id)) return err(BOOKING_NOT_FOUND);
  if (!isUuid(input.roomId)) return err(NO_SUCH_ROOM);
  const [seen, target] = await Promise.all([
    findBooking(ctx.db, id),
    findRoom(ctx.db, input.roomId),
  ]);
  if (!seen) return err(BOOKING_NOT_FOUND);
  if (!target || target.removedAt) return err(NO_SUCH_ROOM);
  let range: { from: LocalDate; to: LocalDate } | null = null;
  try {
    return await withTx(
      ctx.db,
      async (tx): Promise<Result<BookingWithContactView, DomainError>> => {
        const { day } = await innDayOf(ctx, tx);
        const oldTypeId = seen.room?.roomTypeId ?? seen.roomTypeId;
        const types = await lockRoomTypes(tx, [oldTypeId, target.roomTypeId]);
        const row = await lockBooking(tx, id);
        if (!row) return err(BOOKING_NOT_FOUND);
        if (row.status !== "checked_in") return err(notCheckedIn(row));
        if (row.version !== input.version) return err(RECORD_CHANGED);
        if (!row.roomId || !row.room || !row.folio) {
          throw new Error(`Checked-in booking ${row.id} has no room or folio`);
        }
        if (row.roomId === input.roomId) return err(SAME_ROOM);
        const rooms = await lockRooms(tx, [row.roomId, input.roomId]);
        const from = rooms.find((room) => room.id === row.roomId);
        const to = rooms.find((room) => room.id === input.roomId);
        if (!from) throw new Error(`Room ${row.roomId} of booking ${row.id} vanished`);
        if (!to || to.removedAt) return err(NO_SUCH_ROOM);
        // A type changed between the read and the locks: the counts would be unlocked.
        const locked = new Set(types.map((type) => type.id));
        if (!locked.has(from.roomTypeId) || !locked.has(to.roomTypeId)) {
          return err(RECORD_CHANGED);
        }
        if (to.status !== "ready") return err(notReady(to));

        const checkInDate = dateOf(row.checkInDate);
        const before = dateOf(row.checkOutDate);
        const checkOutDate = input.checkOutDate ?? before;
        if (checkOutDate !== before) {
          const refusal = departureRefusal(checkInDate, checkOutDate, day);
          if (refusal) return err(refusal);
        }
        const start = remainingFrom(row, day);
        range = { from: start, to: checkOutDate };
        const clash = await roomClash(tx, {
          roomId: to.id,
          from: start,
          to: checkOutDate,
          excludeBookingId: row.id,
        });
        if (clash) return err(innConflict("room_booked", { clash }));
        // The new room's type gains every remaining night, or, within one type,
        // only the nights a later departure adds (D7).
        const full = await typeRefusal(tx, {
          roomTypeId: to.roomTypeId,
          from: to.roomTypeId === from.roomTypeId ? before : start,
          to: checkOutDate,
          bookingId: row.id,
        });
        if (full) return err(full);

        const now = ctx.clock.now();
        const newRate = input.rate === "new" && to.roomTypeId !== row.roomTypeId;
        const after = written(
          await changeStay(tx, row, {
            roomId: to.id,
            ...(newRate && { roomTypeId: to.roomTypeId }),
            ...(checkOutDate !== before && { checkOutDate }),
          }),
        );
        written(
          await setRoomStatus(tx, {
            roomId: from.id,
            from: "occupied",
            to: "dirty",
            actorId: ctx.actor.id,
          }),
        );
        written(
          await setRoomStatus(tx, {
            roomId: to.id,
            from: "ready",
            to: "occupied",
            actorId: ctx.actor.id,
          }),
        );
        const reason = input.reason?.trim() || null;
        await recordMove(tx, {
          bookingId: row.id,
          fromRoomId: from.id,
          toRoomId: to.id,
          reason,
          actorId: ctx.actor.id,
          at: now,
        });
        const day0 = await openDayOf(tx);
        const posted = await postDueNights(
          tx,
          { bookingId: row.id, folioId: row.folio.id },
          {
            currentNight: day.currentNight,
            postedById: ctx.actor.id,
            businessDayId: day0?.id ?? null,
          },
        );

        await recordBooking(
          ctx,
          tx,
          "booking.moved",
          { id: row.id, guestName: row.guest.fullName },
          {
            room: from.number,
            roomId: from.id,
            roomType: row.roomType.name,
            ...(checkOutDate !== before && { checkOutDate: before }),
          },
          {
            room: to.number,
            roomId: to.id,
            roomType: after.roomType.name,
            rate: to.roomTypeId === from.roomTypeId ? "same" : input.rate,
            ...(checkOutDate !== before && { checkOutDate }),
            ...(reason && { reason }),
            ...(posted > 0 && { nightsPosted: posted }),
          },
        );
        bookingChanged(ctx, row.id);
        roomChanged(ctx, from.id);
        roomChanged(ctx, to.id);
        folioChanged(ctx, row.folio.id);
        return ok(bookingWithContact(after));
      },
    );
  } catch (error) {
    if (error instanceof Refused) return err(error.error);
    if (!isRoomOverlapViolation(error) || !range) throw error;
    const { from, to } = range as { from: LocalDate; to: LocalDate };
    const answer = await overlapAnswer(ctx, { roomId: input.roomId, from, to, bookingId: id });
    if (!answer) throw error;
    return err(answer);
  }
}
