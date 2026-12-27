import type {
  CreateRoom,
  CreateRoomType,
  RemoveRoom,
  RoomTypeView,
  RoomView,
  UpdateRoom,
  UpdateRoomType,
} from "@waldo/contracts";
import type { Tx } from "@waldo/db";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { RECORD_CHANGED, withTx } from "../../transaction";
import { nightsOf } from "../domain/dates";
import { overbookedNights } from "../domain/rules";
import { toRoomView } from "../domain/view";
import { capacityByType, occupancyByNight } from "../repositories/availability";
import {
  findRoom,
  findRoomType,
  lockRoom,
  lockRoomType,
  lockRoomTypes,
  type RoomRow,
} from "../repositories/records";
import {
  bookingsHolding,
  insertRoom,
  insertRoomType,
  isUniqueViolationOf,
  lastLiveCheckOut,
  liveRoomRows,
  markRoomRemoved,
  ROOM_NUMBER_INDEX,
  ROOM_TYPE_NAME_INDEX,
  roomTypeRow,
  roomTypeRows,
  updateRoomRow,
  updateRoomTypeRow,
  type RoomTypeWithRooms,
} from "../repositories/rooms";
import {
  CONFLICT_MESSAGES,
  innConflict,
  innDayOf,
  MANAGE_ROOMS,
  recordRoom,
  recordRoomType,
  ROOM_NOT_FOUND,
  ROOM_TYPE_NOT_FOUND,
  roomChanged,
} from "./shared";

/**
 * Room types, rooms and their removal (FEATURE-0602; EPIC-06/D4, D5), for
 * `inn.room.manage`. Every write is audited (D24) and sends `room.changed`
 * on `frontdesk` and `housekeeping` (D23), with the room's or the type's id.
 */

const invalid = (field: string, message: string): DomainError => ({
  code: "validation",
  message: "Some fields are not valid",
  fields: [{ field, messages: [message] }],
});

/** Spec "Duplicate type name": `RoomType.name` is citext and unique (D4). */
const NAME_TAKEN = invalid("name", "Another room type has this name");
const NO_SUCH_TYPE = invalid("roomTypeId", "No such room type");
/** Spec "Duplicate room number": `room_number_live` (D5). */
const NUMBER_TAKEN: DomainError = {
  ...innConflict("duplicate_number"),
  fields: [{ field: "number", messages: [CONFLICT_MESSAGES.duplicate_number] }],
};

// ── Room types (D4) ───────────────────────────────────────────────────────

/** Every room type, by name, with its live rooms counted. */
export async function listRoomTypes(ctx: Ctx): Promise<Result<RoomTypeView[], DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_ROOMS);
  return ok((await roomTypeRows(ctx.db)).map(roomTypeView));
}

/**
 * Adds a room type (spec "Add a room type"). The contract trims the name
 * and bounds the guests and the rate (spec "Rate not positive"); a name
 * another type has, in any case, is refused on `name`.
 */
export async function createRoomType(
  ctx: Ctx,
  input: CreateRoomType,
): Promise<Result<RoomTypeView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_ROOMS);
  try {
    return await withTx(ctx.db, async (tx): Promise<Result<RoomTypeView, DomainError>> => {
      const created = await insertRoomType(tx, typeFields(input));
      await recordRoomType(ctx, tx, "room-type.created", created, null, typeSnapshot(created));
      roomChanged(ctx, created.id);
      return ok(roomTypeView(created));
    });
  } catch (error) {
    if (isUniqueViolationOf(error, ROOM_TYPE_NAME_INDEX)) return err(NAME_TAKEN);
    throw error;
  }
}

/**
 * Edits a room type with the version check (DEC-0020). A new rate is read
 * by the nights posted from now on; nights already posted keep their
 * amount, and lowering the maximum guests leaves bookings as they are (D4).
 */
export async function updateRoomType(
  ctx: Ctx,
  id: string,
  input: UpdateRoomType,
): Promise<Result<RoomTypeView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_ROOMS);
  if (!isUuid(id)) return err(ROOM_TYPE_NOT_FOUND);
  try {
    return await withTx(ctx.db, async (tx): Promise<Result<RoomTypeView, DomainError>> => {
      const before = await roomTypeRow(tx, id);
      if (!before) return err(ROOM_TYPE_NOT_FOUND);
      const updated = await updateRoomTypeRow(tx, id, input.version, typeFields(input));
      if (!updated.ok) return updated;
      const after = (await roomTypeRow(tx, id))!;
      await recordRoomType(
        ctx,
        tx,
        "room-type.changed",
        after,
        typeSnapshot(before),
        typeSnapshot(after),
      );
      roomChanged(ctx, id);
      return ok(roomTypeView(after));
    });
  } catch (error) {
    if (isUniqueViolationOf(error, ROOM_TYPE_NAME_INDEX)) return err(NAME_TAKEN);
    throw error;
  }
}

const typeFields = (input: CreateRoomType) => ({
  name: input.name,
  maxGuests: input.maxGuests,
  nightlyRate: input.nightlyRate,
  description: input.description || null,
});

function roomTypeView(row: RoomTypeWithRooms): RoomTypeView {
  return {
    id: row.id,
    name: row.name,
    maxGuests: row.maxGuests,
    nightlyRate: row.nightlyRate,
    description: row.description,
    rooms: row.rooms,
    version: row.version,
  };
}

const typeSnapshot = (row: RoomTypeWithRooms) => ({
  name: row.name,
  maxGuests: row.maxGuests,
  nightlyRate: row.nightlyRate,
  description: row.description,
});

// ── Rooms (D5) ────────────────────────────────────────────────────────────

const numberOrder = new Intl.Collator("en", { numeric: true });

/** The live rooms, by number ("9" before "10"). */
export async function listRooms(ctx: Ctx): Promise<Result<RoomView[], DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_ROOMS);
  const rows = await liveRoomRows(ctx.db);
  return ok(rows.toSorted((a, b) => numberOrder.compare(a.number, b.number)).map(toRoomView));
}

/**
 * Adds a room of a type, `ready` (spec "Add a room"). A number a live room
 * has is `conflict` with `details.reason = "duplicate_number"` (spec
 * "Duplicate room number"). A new room only adds capacity, so no type is
 * locked.
 */
export async function createRoom(
  ctx: Ctx,
  input: CreateRoom,
): Promise<Result<RoomView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_ROOMS);
  if (!isUuid(input.roomTypeId)) return err(NO_SUCH_TYPE);
  try {
    return await withTx(ctx.db, async (tx): Promise<Result<RoomView, DomainError>> => {
      if (!(await findRoomType(tx, input.roomTypeId))) return err(NO_SUCH_TYPE);
      const created = await insertRoom(tx, roomFields(input));
      await recordRoom(ctx, tx, "room.created", created, null, roomSnapshot(created));
      roomChanged(ctx, created.id);
      return ok(toRoomView(created));
    });
  } catch (error) {
    if (isUniqueViolationOf(error, ROOM_NUMBER_INDEX)) return err(NUMBER_TAKEN);
    throw error;
  }
}

/**
 * Edits a live room's number, floor and type with the version check. A
 * change of type is refused while the room holds a booking that has not
 * ended (`room_has_booking`, spec "Change the type of a booked room"), or
 * when the old type would be left with fewer rooms than bookings on a
 * night from tonight on (`type_full`). Both types are locked first (D1).
 */
export async function updateRoom(
  ctx: Ctx,
  id: string,
  input: UpdateRoom,
): Promise<Result<RoomView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_ROOMS);
  if (!isUuid(id)) return err(ROOM_NOT_FOUND);
  if (!isUuid(input.roomTypeId)) return err(NO_SUCH_TYPE);
  try {
    return await withTx(ctx.db, async (tx): Promise<Result<RoomView, DomainError>> => {
      const seen = await findRoom(tx, id);
      if (!seen || seen.removedAt) return err(ROOM_NOT_FOUND);
      const retype = seen.roomTypeId !== input.roomTypeId;
      if (retype) {
        // D1's order: the room types, then the room.
        const types = await lockRoomTypes(tx, [seen.roomTypeId, input.roomTypeId]);
        if (!types.some((type) => type.id === input.roomTypeId)) return err(NO_SUCH_TYPE);
      }
      const before = await lockRoom(tx, id);
      if (!before || before.removedAt) return err(ROOM_NOT_FOUND);
      // A change since `seen` (its type included) bumped the version.
      if (before.version !== input.version) return err(RECORD_CHANGED);
      if (retype) {
        const refusal = await refusalToLeaveType(ctx, tx, before);
        if (refusal) return err(refusal);
      }
      const updated = await updateRoomRow(tx, id, input.version, roomFields(input));
      if (!updated.ok) return updated;
      const after = (await findRoom(tx, id))!;
      await recordRoom(ctx, tx, "room.changed", after, roomSnapshot(before), roomSnapshot(after));
      roomChanged(ctx, id);
      return ok(toRoomView(after));
    });
  } catch (error) {
    if (isUniqueViolationOf(error, ROOM_NUMBER_INDEX)) return err(NUMBER_TAKEN);
    throw error;
  }
}

/**
 * Removes a live room by setting `removedAt`, with the version check and
 * the type change's two refusals (spec "Room with a future booking"). Past
 * stays keep pointing at it, and its number is free again (spec "Remove a
 * free room").
 */
export async function removeRoom(
  ctx: Ctx,
  id: string,
  input: RemoveRoom,
): Promise<Result<RoomView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_ROOMS);
  if (!isUuid(id)) return err(ROOM_NOT_FOUND);
  return withTx(ctx.db, async (tx): Promise<Result<RoomView, DomainError>> => {
    const seen = await findRoom(tx, id);
    if (!seen || seen.removedAt) return err(ROOM_NOT_FOUND);
    await lockRoomType(tx, seen.roomTypeId);
    const before = await lockRoom(tx, id);
    if (!before || before.removedAt) return err(ROOM_NOT_FOUND);
    if (before.version !== input.version) return err(RECORD_CHANGED);
    const refusal = await refusalToLeaveType(ctx, tx, before);
    if (refusal) return err(refusal);
    const removed = await markRoomRemoved(tx, id, input.version, ctx.clock.now());
    if (!removed.ok) return removed;
    const after = (await findRoom(tx, id))!;
    await recordRoom(ctx, tx, "room.removed", after, roomSnapshot(before), null);
    roomChanged(ctx, id);
    return ok(toRoomView(after));
  });
}

/**
 * Why the room may not leave its type (a type change or removal, D5), or
 * `null`. Call it with the room's type and the room locked. A booking that
 * holds the room comes first; then, unless the room is out of order and so
 * counts for nothing already (D7), the type's capacity less this room
 * against its occupancy on every night from tonight on.
 */
async function refusalToLeaveType(ctx: Ctx, tx: Tx, room: RoomRow): Promise<DomainError | null> {
  const { day } = await innDayOf(ctx, tx);
  const bookings = await bookingsHolding(tx, room.id, day.currentNight);
  if (bookings.length > 0) return innConflict("room_has_booking", { bookings });
  if (room.status === "out_of_order") return null;

  const typeId = room.roomTypeId;
  const last = await lastLiveCheckOut(tx, typeId);
  if (!last || last <= day.currentNight) return null;
  const capacity = (await capacityByType(tx, [typeId])).get(typeId) ?? 0;
  const occupancy = await occupancyByNight(tx, {
    roomTypeIds: [typeId],
    from: day.currentNight,
    to: last,
  });
  const [short] = overbookedNights(
    capacity - 1,
    occupancy.get(typeId) ?? new Map(),
    nightsOf(day.currentNight, last),
  );
  return short ? innConflict("type_full", { night: short.date }) : null;
}

const roomFields = (input: CreateRoom) => ({
  number: input.number,
  floor: input.floor,
  roomTypeId: input.roomTypeId,
});

const roomSnapshot = (row: RoomRow) => ({
  number: row.number,
  floor: row.floor,
  roomTypeId: row.roomTypeId,
  roomType: row.roomType.name,
});
