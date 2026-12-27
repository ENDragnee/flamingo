import type { BookingListView } from "@waldo/contracts";
import { Prisma, type Db } from "@waldo/db";
import { dbDate, type InnDay } from "../domain/dates";
import { ROOM_SELECT, type RoomRow } from "./records";

/**
 * The room board's and the Bookings screen's queries (EPIC-06/D21). They
 * are plain reads on `(status, checkInDate)` and the partial index
 * `booking_live_by_dates` (D25); D3's rules in `domain/rules.ts` decide the
 * marks on each row.
 */

/** What the board and the lists show of a booking: the guest's name and phone, never the ID. */
export const LISTED_BOOKING_SELECT = {
  id: true,
  roomId: true,
  guests: true,
  checkInDate: true,
  checkOutDate: true,
  status: true,
  checkedOutAt: true,
  endedAt: true,
  guest: { select: { fullName: true, phone: true } },
  roomType: { select: { id: true, name: true } },
  room: { select: { id: true, number: true } },
  folio: { select: { id: true } },
} as const satisfies Prisma.BookingSelect;
export type ListedBookingRow = Prisma.BookingGetPayload<{ select: typeof LISTED_BOOKING_SELECT }>;

/** Every live room, by floor and number. */
export function boardRooms(db: Db): Promise<RoomRow[]> {
  return db.room.findMany({
    where: { removedAt: null },
    orderBy: [{ floor: "asc" }, { number: "asc" }, { id: "asc" }],
    select: ROOM_SELECT,
  });
}

/**
 * The bookings the board marks (D21): every `checked_in` one, and every
 * `booked` one from `today` or before, which are the arrivals and those not
 * closed. Oldest check-in first.
 */
export function boardBookings(db: Db, day: InnDay): Promise<ListedBookingRow[]> {
  return db.booking.findMany({
    where: {
      OR: [{ status: "checked_in" }, { status: "booked", checkInDate: { lte: dbDate(day.today) } }],
    },
    orderBy: [{ checkInDate: "asc" }, { id: "asc" }],
    select: LISTED_BOOKING_SELECT,
  });
}

/** Every room type, by name, for the overbooked nights. */
export function boardRoomTypes(db: Db): Promise<{ id: string; name: string }[]> {
  return db.roomType.findMany({
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: { id: true, name: true },
  });
}

// ── The Bookings screen (D21) ─────────────────────────────────────────────

/** Where a past booking's list is: its end and id, the `nextCursor` of the page before. */
export interface ListPosition {
  endAt: Date;
  id: string;
}

/** `q` inside a `LIKE` pattern, its wildcards taken literally. */
const pattern = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/**
 * `q` against the guest's name, surname or phone, or the room number,
 * without regard to case. A phone typed as "0911 22 33 44" or "+251 911…"
 * also matches by its digits, without the leading 0 a local number has.
 */
function matching(q: string | undefined): Prisma.Sql {
  if (!q) return Prisma.empty;
  const like = pattern(q);
  const digits = /^\+?[\d\s-]+$/.test(q) ? q.replace(/\D/g, "").replace(/^0/, "") : "";
  const byDigits =
    digits.length >= 3 ? Prisma.sql`OR g."phone" LIKE ${pattern(digits)}` : Prisma.empty;
  return Prisma.sql`AND (
    g."fullName" ILIKE ${like} OR g."surname" ILIKE ${like} OR g."phone" ILIKE ${like}
    OR r."number" ILIKE ${like} ${byDigits}
  )`;
}

/** Each view's bookings and their order (D21), in D3's words. */
function viewOf(view: BookingListView, day: InnDay): { where: Prisma.Sql; order: Prisma.Sql } {
  const today = day.today;
  switch (view) {
    case "arrivals":
      // Arriving and not closed: every `booked` one from today or before.
      return {
        where: Prisma.sql`b."status" = 'booked' AND b."checkInDate" <= ${today}::date`,
        order: Prisma.sql`b."checkInDate" ASC, b."id" ASC`,
      };
    case "in_house":
      return {
        where: Prisma.sql`b."status" = 'checked_in'`,
        order: Prisma.sql`b."checkOutDate" ASC, b."id" ASC`,
      };
    case "departures":
      return {
        where: Prisma.sql`b."status" = 'checked_in' AND b."checkOutDate" <= ${today}::date`,
        order: Prisma.sql`b."checkOutDate" ASC, b."id" ASC`,
      };
    case "upcoming":
      return {
        where: Prisma.sql`b."status" = 'booked' AND b."checkInDate" > ${today}::date`,
        order: Prisma.sql`b."checkInDate" ASC, b."id" ASC`,
      };
    case "past":
      return {
        where: Prisma.sql`b."status" IN ('checked_out', 'cancelled', 'no_show')`,
        order: Prisma.sql`COALESCE(b."checkedOutAt", b."endedAt") DESC, b."id" DESC`,
      };
  }
}

/**
 * One view's bookings matching `q`, in the view's order. `past` is newest
 * end first (check-out, cancel or no-show), `limit` rows after `after`;
 * the other views are whole.
 */
export async function listedBookings(
  db: Db,
  query: {
    view: BookingListView;
    day: InnDay;
    q?: string | undefined;
    after?: ListPosition | undefined;
    limit?: number | undefined;
  },
): Promise<ListedBookingRow[]> {
  const { where, order } = viewOf(query.view, query.day);
  const after = query.after
    ? Prisma.sql`AND (COALESCE(b."checkedOutAt", b."endedAt"), b."id") < (${query.after.endAt}::timestamptz, ${query.after.id}::uuid)`
    : Prisma.empty;
  const limit = query.limit === undefined ? Prisma.empty : Prisma.sql`LIMIT ${query.limit}`;
  const ids = await db.$queryRaw<{ id: string }[]>`
    SELECT b."id"::text AS "id"
    FROM "Booking" b
    JOIN "Guest" g ON g."id" = b."guestId"
    LEFT JOIN "Room" r ON r."id" = b."roomId"
    WHERE ${where} ${matching(query.q)} ${after}
    ORDER BY ${order}
    ${limit}`;
  if (ids.length === 0) return [];
  const rows = await db.booking.findMany({
    where: { id: { in: ids.map(({ id }) => id) } },
    select: LISTED_BOOKING_SELECT,
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap(({ id }) => byId.get(id) ?? []);
}
