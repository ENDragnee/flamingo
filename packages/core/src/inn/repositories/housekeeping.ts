import type { RoomStatus } from "@waldo/contracts";
import type { Db, Tx } from "@waldo/db";
import { dbDate, type LocalDate } from "../domain/dates";

/**
 * The housekeeping board's reads and the room-ready notification's
 * recipients (EPIC-06/D20). Status changes go through `setRoomStatus`
 * (`room-status.ts`), which every lane shares.
 */

/** A live room as the housekeeping board shows it, without a guest. */
export interface HousekeepingRoomRow {
  id: string;
  number: string;
  floor: number;
  status: RoomStatus;
  outOfOrderNote: string | null;
  version: number;
  roomType: { id: string; name: string };
}

/** Every live room (not removed), with its type. */
export function liveRooms(db: Db | Tx): Promise<HousekeepingRoomRow[]> {
  return db.room.findMany({
    where: { removedAt: null },
    select: {
      id: true,
      number: true,
      floor: true,
      status: true,
      outOfOrderNote: true,
      version: true,
      roomType: { select: { id: true, name: true } },
    },
    orderBy: [{ floor: "asc" }, { number: "asc" }],
  });
}

/** Each room's last status change: when and the name of who made it. */
export async function lastStatusChanges(
  db: Db | Tx,
  roomIds: readonly string[],
): Promise<Map<string, { at: Date; by: string }>> {
  const changes = new Map<string, { at: Date; by: string }>();
  if (roomIds.length === 0) return changes;
  // One row per room: the newest by time, then by id (both rise together).
  const rows = await db.$queryRaw<{ roomId: string; at: Date; name: string }[]>`
    SELECT DISTINCT ON (l."roomId") l."roomId", l."at", u."name"
    FROM "RoomStatusLog" l
    JOIN "User" u ON u."id" = l."actorId"
    WHERE l."roomId" = ANY(${[...roomIds]}::uuid[])
    ORDER BY l."roomId", l."at" DESC, l."id" DESC`;
  for (const row of rows) changes.set(row.roomId, { at: row.at, by: row.name });
  return changes;
}

/** What the board and the notification read of a booking that may be arriving. */
export interface ArrivalRow {
  id: string;
  roomId: string | null;
  checkInDate: Date;
  checkOutDate: Date;
  roomType: { id: string; name: string };
  guest: { fullName: string };
}

const ARRIVAL_SELECT = {
  id: true,
  roomId: true,
  checkInDate: true,
  checkOutDate: true,
  roomType: { select: { id: true, name: true } },
  guest: { select: { fullName: true } },
} as const;

/**
 * The `booked` bookings that can be arriving now (D3): `checkInDate <= today`
 * and `checkOutDate > currentNight`. The caller applies `isArriving` too.
 * With `roomId`, only that room's; with `roomId: null`, only those with no
 * room yet; without it, all.
 */
export function bookedArrivals(
  db: Db | Tx,
  day: { today: LocalDate; currentNight: LocalDate },
  filter: { roomId?: string | null } = {},
): Promise<ArrivalRow[]> {
  return db.booking.findMany({
    where: {
      status: "booked",
      checkInDate: { lte: dbDate(day.today) },
      checkOutDate: { gt: dbDate(day.currentNight) },
      ...(filter.roomId !== undefined && { roomId: filter.roomId }),
    },
    select: ARRIVAL_SELECT,
    orderBy: [{ checkInDate: "asc" }, { id: "asc" }],
  });
}

/**
 * The active accounts whose role holds `permission`: admin holds every one
 * (`"*"`, no rows stored), other roles through their grants. For the
 * room-ready notification, which goes to front desk (D20).
 */
export function activeHoldersOf(tx: Tx, permission: string): Promise<{ id: string }[]> {
  return tx.user.findMany({
    where: {
      banned: false,
      OR: [{ role: "admin" }, { roleRecord: { permissions: { some: { permission } } } }],
    },
    select: { id: true },
    orderBy: { id: "asc" },
  });
}
