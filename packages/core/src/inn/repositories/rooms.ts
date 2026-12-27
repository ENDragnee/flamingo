import {
  conditionalUpdate,
  Prisma,
  type Db,
  type RecordChanged,
  type Tx,
  versionedUpdate,
} from "@waldo/db";
import { newId, type Result } from "@waldo/shared";
import { dateOf, dbDate, type LocalDate } from "../domain/dates";
import { ROOM_SELECT, ROOM_TYPE_SELECT, type RoomRow, type RoomTypeRow } from "./records";

/**
 * Room types, rooms and the inn times' writes (FEATURE-0602; EPIC-06/D4 to
 * D6). The shared reads and locks are in `records.ts`; `innSettings` reads
 * the times.
 */

/** A room type with its live rooms counted, out of order included (D4). */
export type RoomTypeWithRooms = RoomTypeRow & { rooms: number };

const ROOM_TYPE_WITH_ROOMS = {
  ...ROOM_TYPE_SELECT,
  _count: { select: { rooms: { where: { removedAt: null } } } },
} as const satisfies Prisma.RoomTypeSelect;

type RoomTypeCounted = Prisma.RoomTypeGetPayload<{ select: typeof ROOM_TYPE_WITH_ROOMS }>;

const withRooms = ({ _count, ...row }: RoomTypeCounted): RoomTypeWithRooms => ({
  ...row,
  rooms: _count.rooms,
});

/** Every room type, by name. */
export async function roomTypeRows(db: Db | Tx): Promise<RoomTypeWithRooms[]> {
  const rows = await db.roomType.findMany({
    select: ROOM_TYPE_WITH_ROOMS,
    orderBy: { name: "asc" },
  });
  return rows.map(withRooms);
}

export async function roomTypeRow(db: Db | Tx, id: string): Promise<RoomTypeWithRooms | null> {
  const row = await db.roomType.findUnique({ where: { id }, select: ROOM_TYPE_WITH_ROOMS });
  return row ? withRooms(row) : null;
}

export interface RoomTypeFields {
  name: string;
  maxGuests: number;
  nightlyRate: number;
  description: string | null;
}

export async function insertRoomType(tx: Tx, fields: RoomTypeFields): Promise<RoomTypeWithRooms> {
  const row = await tx.roomType.create({
    data: { id: newId(), ...fields },
    select: ROOM_TYPE_WITH_ROOMS,
  });
  return withRooms(row);
}

/** Saves a room type's fields while it still has `version`, and bumps it (DEC-0020). */
export function updateRoomTypeRow(
  tx: Tx,
  id: string,
  version: number,
  fields: RoomTypeFields,
): Promise<Result<unknown, RecordChanged>> {
  return versionedUpdate(tx.roomType, { id, version, data: fields });
}

/** Every live room, in no particular order. */
export function liveRoomRows(db: Db | Tx): Promise<RoomRow[]> {
  return db.room.findMany({ where: { removedAt: null }, select: ROOM_SELECT });
}

export interface RoomFields {
  number: string;
  floor: number;
  roomTypeId: string;
}

/** A new room, `ready` (D5). */
export function insertRoom(tx: Tx, fields: RoomFields): Promise<RoomRow> {
  return tx.room.create({
    data: { id: newId(), ...fields, status: "ready" },
    select: ROOM_SELECT,
  });
}

/** Saves a live room's fields while it still has `version`, and bumps it (DEC-0020). */
export function updateRoomRow(
  tx: Tx,
  id: string,
  version: number,
  fields: RoomFields,
): Promise<Result<unknown, RecordChanged>> {
  return conditionalUpdate(tx.room, {
    where: { id, version, removedAt: null },
    data: { ...fields, version: { increment: 1 } },
  });
}

/** Removes a live room at `at` while it still has `version`, and bumps it (D5). */
export function markRoomRemoved(
  tx: Tx,
  id: string,
  version: number,
  at: Date,
): Promise<Result<unknown, RecordChanged>> {
  return conditionalUpdate(tx.room, {
    where: { id, version, removedAt: null },
    data: { removedAt: at, version: { increment: 1 } },
  });
}

/** A booking that keeps a room from changing type or being removed (D5). */
export interface HeldBy {
  id: string;
  guestName: string;
  checkInDate: LocalDate;
  checkOutDate: LocalDate;
}

/**
 * The room's live bookings that have not ended: `booked` ones whose stay
 * runs past `currentNight`, and every `checked_in` one, an overdue stay
 * included, since the guest is still in the room (D5). By arrival.
 */
export async function bookingsHolding(
  tx: Tx,
  roomId: string,
  currentNight: LocalDate,
): Promise<HeldBy[]> {
  const rows = await tx.booking.findMany({
    where: {
      roomId,
      OR: [
        { status: "booked", checkOutDate: { gt: dbDate(currentNight) } },
        { status: "checked_in" },
      ],
    },
    select: {
      id: true,
      checkInDate: true,
      checkOutDate: true,
      guest: { select: { fullName: true } },
    },
    orderBy: [{ checkInDate: "asc" }, { id: "asc" }],
  });
  return rows.map((row) => ({
    id: row.id,
    guestName: row.guest.fullName,
    checkInDate: dateOf(row.checkInDate),
    checkOutDate: dateOf(row.checkOutDate),
  }));
}

/**
 * The last check-out date of the live bookings that count in the type (D7:
 * assigned to a room of it or, with no room, booked as it), or `null` when
 * none does. Occupancy from tonight up to it is all that can exceed capacity.
 */
export async function lastLiveCheckOut(db: Db | Tx, roomTypeId: string): Promise<LocalDate | null> {
  const { _max } = await db.booking.aggregate({
    where: {
      status: { in: ["booked", "checked_in"] },
      OR: [{ roomId: null, roomTypeId }, { room: { roomTypeId } }],
    },
    _max: { checkOutDate: true },
  });
  return _max.checkOutDate ? dateOf(_max.checkOutDate) : null;
}

// ── The inn times (D6) ────────────────────────────────────────────────────

/** Makes sure the venue settings row exists, so its version can be checked. */
export async function ensureVenueSettings(tx: Tx): Promise<void> {
  await tx.venueSettings.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
}

/** Sets the check-in and check-out times while the row still has `version`, and bumps it. */
export function updateInnTimes(
  tx: Tx,
  version: number,
  times: { checkInTime: string; checkOutTime: string },
): Promise<Result<unknown, RecordChanged>> {
  return conditionalUpdate(tx.venueSettings, {
    where: { id: 1, version },
    data: { ...times, version: { increment: 1 } },
  });
}

// ── Database refusals ─────────────────────────────────────────────────────

/** The unique index on `RoomType.name` (citext, so case is ignored; D4). */
export const ROOM_TYPE_NAME_INDEX = "RoomType_name_key";
/** The partial unique index on live rooms' numbers (D5). */
export const ROOM_NUMBER_INDEX = "room_number_live";

/**
 * True when `error` is the unique violation of the index named `index`.
 * Only these named indexes are mapped: any other database error stays a 500.
 */
export function isUniqueViolationOf(error: unknown, index: string): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") {
    return false;
  }
  const cause = (error.meta?.driverAdapterError as { cause?: { constraint?: { index?: string } } })
    ?.cause;
  return cause?.constraint?.index === index;
}
