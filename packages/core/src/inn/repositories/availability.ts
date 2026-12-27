import type { Db, Tx } from "@waldo/db";
import { dateOf, type LocalDate } from "../domain/dates";

/**
 * The counts availability is decided on (EPIC-06/D7). Take the room types'
 * locks (`lockRoomTypes`) before counting in a write, so the count cannot
 * change before the write commits.
 */

/** Live rooms that are not out of order, per type; a type with none is 0. */
export async function capacityByType(
  db: Db | Tx,
  roomTypeIds: readonly string[],
): Promise<Map<string, number>> {
  const capacity = new Map<string, number>(roomTypeIds.map((id) => [id, 0]));
  if (roomTypeIds.length === 0) return capacity;
  const rows = await db.room.groupBy({
    by: ["roomTypeId"],
    where: {
      roomTypeId: { in: [...roomTypeIds] },
      removedAt: null,
      status: { not: "out_of_order" },
    },
    _count: { _all: true },
  });
  for (const row of rows) capacity.set(row.roomTypeId, row._count._all);
  return capacity;
}

/**
 * Occupancy per type and night of `[from, to)`: the `booked` and
 * `checked_in` bookings covering the night that hold a room of the type,
 * assigned to a room of it or, with no room, booked as it. A booking's room
 * decides its type once it has one (D7, D15). `excludeBookingId` leaves out
 * the booking being changed (D9). Every night of the range is in the map.
 */
export async function occupancyByNight(
  db: Db | Tx,
  query: {
    roomTypeIds: readonly string[];
    from: LocalDate;
    to: LocalDate;
    excludeBookingId?: string | undefined;
  },
): Promise<Map<string, Map<LocalDate, number>>> {
  const occupancy = new Map<string, Map<LocalDate, number>>(
    query.roomTypeIds.map((id) => [id, new Map()]),
  );
  if (query.roomTypeIds.length === 0 || query.to <= query.from) return occupancy;
  const rows = await db.$queryRaw<{ typeId: string; night: Date; taken: number }[]>`
    WITH live AS (
      SELECT b."id", b."checkInDate", b."checkOutDate",
             COALESCE(r."roomTypeId", b."roomTypeId") AS "typeId"
      FROM "Booking" b
      LEFT JOIN "Room" r ON r."id" = b."roomId"
      WHERE b."status" IN ('booked', 'checked_in')
        AND b."checkInDate" < ${query.to}::date
        AND b."checkOutDate" > ${query.from}::date
        AND b."id" IS DISTINCT FROM ${query.excludeBookingId ?? null}::uuid
    )
    SELECT t."typeId"::text AS "typeId", n::date AS "night", count(live."id")::int AS "taken"
    FROM unnest(${[...query.roomTypeIds]}::uuid[]) AS t("typeId")
    CROSS JOIN generate_series(${query.from}::date, ${query.to}::date - 1, interval '1 day') AS n
    LEFT JOIN live
      ON live."typeId" = t."typeId" AND live."checkInDate" <= n AND live."checkOutDate" > n
    GROUP BY t."typeId", n
    ORDER BY n`;
  for (const row of rows) occupancy.get(row.typeId)?.set(dateOf(row.night), row.taken);
  return occupancy;
}

/** The live booking of `roomId` that meets `[from, to)`, if any: the clash D7 names. */
export async function roomClash(
  db: Db | Tx,
  query: { roomId: string; from: LocalDate; to: LocalDate; excludeBookingId?: string | undefined },
) {
  const row = await db.booking.findFirst({
    where: {
      roomId: query.roomId,
      status: { in: ["booked", "checked_in"] },
      checkInDate: { lt: new Date(`${query.to}T00:00:00.000Z`) },
      checkOutDate: { gt: new Date(`${query.from}T00:00:00.000Z`) },
      ...(query.excludeBookingId ? { id: { not: query.excludeBookingId } } : {}),
    },
    select: {
      id: true,
      checkInDate: true,
      checkOutDate: true,
      guest: { select: { fullName: true } },
    },
    orderBy: { checkInDate: "asc" },
  });
  return row
    ? {
        id: row.id,
        guestName: row.guest.fullName,
        checkInDate: dateOf(row.checkInDate),
        checkOutDate: dateOf(row.checkOutDate),
      }
    : null;
}

/**
 * The live rooms that are not out of order and have no live booking on any
 * night of `[from, to)`, by number (check-in's room picker, a move's
 * offers, D11, D14, D15). `roomTypeId` keeps one type's.
 */
export function freeRooms(
  db: Db | Tx,
  query: {
    from: LocalDate;
    to: LocalDate;
    roomTypeId?: string | undefined;
    excludeBookingId?: string | undefined;
  },
) {
  return db.room.findMany({
    where: {
      removedAt: null,
      status: { not: "out_of_order" },
      ...(query.roomTypeId ? { roomTypeId: query.roomTypeId } : {}),
      bookings: {
        none: {
          status: { in: ["booked", "checked_in"] },
          checkInDate: { lt: new Date(`${query.to}T00:00:00.000Z`) },
          checkOutDate: { gt: new Date(`${query.from}T00:00:00.000Z`) },
          ...(query.excludeBookingId ? { id: { not: query.excludeBookingId } } : {}),
        },
      },
    },
    select: {
      id: true,
      number: true,
      floor: true,
      status: true,
      roomType: { select: { id: true, name: true } },
    },
    orderBy: { number: "asc" },
  });
}
