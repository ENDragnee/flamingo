import type { Station } from "@waldo/contracts";
import type { Tx } from "@waldo/db";
import { countedBillPaymentsSql, type DayFilter } from "./money";

/**
 * The dashboard's reads (EPIC-07/D6), each one statement, run one after
 * another in the answer's snapshot (D1). They read other modules' tables
 * and never write. The money comes from `money.ts` (D4, D9); the counts
 * here are of rows as they are now; the inn's and the lounge's rows are
 * read raw, and their own rules in `services/dashboard.ts` mark them.
 */

/** A line of a counted bill, for the station split (D5). */
export interface StationLine {
  billId: string;
  /** Σ `amount` of the bill's counted payments on the day. */
  billAmount: number;
  lineId: string;
  station: Station;
  /** `unitPrice × quantity` less its applied item adjustments' stored amounts. */
  net: number;
}

/**
 * Every line of the bills with counted payments on the days, with the
 * bill's counted amount: the lines of its `served` rounds (a paid bill has
 * no other, EPIC-04/D2), each with its net (D5). By bill, then line id.
 */
export function stationLines(db: Tx, filter: DayFilter): Promise<StationLine[]> {
  return db.$queryRaw<StationLine[]>`
    WITH counted AS (${countedBillPaymentsSql(filter)}),
    bills AS (
      SELECT "billId", SUM("amount")::int AS "billAmount" FROM counted GROUP BY "billId"
    )
    SELECT bills."billId", bills."billAmount", ri."id" AS "lineId", ri."station"::text AS "station",
           GREATEST(0, ri."unitPrice" * ri."quantity" - COALESCE((
             SELECT SUM(a."amount") FROM "Adjustment" a
             WHERE a."roundItemId" = ri."id" AND a."status" = 'applied'
           ), 0))::int AS "net"
    FROM bills
    JOIN "Round" r ON r."billId" = bills."billId" AND r."status" = 'served'
    JOIN "RoundItem" ri ON ri."roundId" = r."id"
    ORDER BY bills."billId", ri."id"`;
}

/** The floor and Needs you, now (D6). */
export interface FloorCounts {
  openBills: number;
  openTabs: number;
  tablesOccupied: number;
  tablesTotal: number;
  roundsAwaiting: number;
  openCalls: number;
  approvals: number;
  reviews: number;
}

/**
 * Open bills (`kind` `table`) and tabs; live tables (of a live section) with
 * an open bill, of live tables; rounds `pending`; calls `open`; adjustments
 * `pending_approval`; and the payments billing's review list waits on
 * (EPIC-04/D10: manual, typed card with a reason, or an overpayment, not
 * yet reviewed).
 */
export async function floorCounts(db: Tx): Promise<FloorCounts> {
  const [row] = await db.$queryRaw<FloorCounts[]>`
    WITH live AS (
      SELECT t."id" FROM "DiningTable" t JOIN "Section" s ON s."id" = t."sectionId"
      WHERE t."removedAt" IS NULL AND s."removedAt" IS NULL
    )
    SELECT
      (SELECT COUNT(*) FROM "Bill" WHERE "status" = 'open' AND "kind" = 'table')::int AS "openBills",
      (SELECT COUNT(*) FROM "Bill" WHERE "status" = 'open' AND "kind" = 'tab')::int AS "openTabs",
      (SELECT COUNT(*) FROM live
        WHERE EXISTS (SELECT 1 FROM "Bill" b WHERE b."tableId" = live."id" AND b."status" = 'open')
      )::int AS "tablesOccupied",
      (SELECT COUNT(*) FROM live)::int AS "tablesTotal",
      (SELECT COUNT(*) FROM "Round" WHERE "status" = 'pending')::int AS "roundsAwaiting",
      (SELECT COUNT(*) FROM "TableCall" WHERE "status" = 'open')::int AS "openCalls",
      (SELECT COUNT(*) FROM "Adjustment" WHERE "status" = 'pending_approval')::int AS "approvals",
      (SELECT COUNT(*) FROM "Payment"
        WHERE "reviewedAt" IS NULL
          AND ("entry" = 'manual' OR "isOverpayment"
               OR ("entry" = 'pos' AND "manualReason" IS NOT NULL))
      )::int AS "reviews"`;
  return row!;
}

/** One station's tickets now (D6). */
export interface StationCounts {
  station: Station;
  waiting: number;
  late: number;
  ready: number;
}

/**
 * Per station: tickets waiting (`queued`, `preparing`, `on_hold`), of which
 * late (approved before `lateBefore`, EPIC-03/D6), and `ready`. A station
 * with none has no row.
 */
export function stationCounts(db: Tx, lateBefore: Date): Promise<StationCounts[]> {
  return db.$queryRaw<StationCounts[]>`
    SELECT "station"::text AS "station",
           COUNT(*) FILTER (WHERE "status" IN ('queued', 'preparing', 'on_hold'))::int AS "waiting",
           COUNT(*) FILTER (
             WHERE "status" IN ('queued', 'preparing', 'on_hold') AND "approvedAt" < ${lateBefore}
           )::int AS "late",
           COUNT(*) FILTER (WHERE "status" = 'ready')::int AS "ready"
    FROM "Ticket"
    WHERE "status" IN ('queued', 'preparing', 'on_hold', 'ready')
    GROUP BY "station"`;
}

/** The venue's `timezone` and `checkOutTime`, for the inn's "today" (EPIC-06/D3). */
export async function innTimes(db: Tx): Promise<{ timezone: string; checkOutTime: string }> {
  const row = await db.venueSettings.findUnique({
    where: { id: 1 },
    select: { timezone: true, checkOutTime: true },
  });
  // The columns' defaults, as `inn` reads them with no settings row.
  return row ?? { timezone: "Africa/Addis_Ababa", checkOutTime: "11:00" };
}

/** Live rooms: how many, and how many are out of order. */
export async function liveRooms(db: Tx): Promise<{ total: number; outOfOrder: number }> {
  const [row] = await db.$queryRaw<{ total: number; outOfOrder: number }[]>`
    SELECT COUNT(*)::int AS "total",
           COUNT(*) FILTER (WHERE "status" = 'out_of_order')::int AS "outOfOrder"
    FROM "Room" WHERE "removedAt" IS NULL`;
  return row ?? { total: 0, outOfOrder: 0 };
}

/** A booking as the inn's rules read it, its dates as `@db.Date`s. */
export interface DashboardBooking {
  roomId: string | null;
  status: "booked" | "checked_in";
  checkInDate: Date;
  checkOutDate: Date;
  /** Its room is live. */
  liveRoom: boolean;
}

/**
 * The bookings the room board marks (EPIC-06/D21): every `checked_in` one,
 * and every `booked` one from `today` or before.
 */
export async function boardBookings(db: Tx, today: Date): Promise<DashboardBooking[]> {
  const rows = await db.booking.findMany({
    where: {
      OR: [{ status: "checked_in" }, { status: "booked", checkInDate: { lte: today } }],
    },
    select: {
      roomId: true,
      status: true,
      checkInDate: true,
      checkOutDate: true,
      room: { select: { removedAt: true } },
    },
  });
  return rows.map(({ room, status, ...row }) => ({
    ...row,
    status: status as DashboardBooking["status"],
    liveRoom: room !== null && room.removedAt === null,
  }));
}

/** A reservation as the lounge's rules read it. */
export interface DashboardReservation {
  status: "booked" | "seated" | "completed" | "cancelled" | "no_show";
  startsAt: Date;
  endsAt: Date;
}

/**
 * The reservations that may be on the lounge's Today list (EPIC-05/D11):
 * starting in `[start, end)`, seated, or booked with a window not ended.
 * `listViewOf` decides which are.
 */
export function todayCandidates(
  db: Tx,
  day: { start: Date; end: Date },
  now: Date,
): Promise<DashboardReservation[]> {
  return db.reservation.findMany({
    where: {
      OR: [
        { startsAt: { gte: day.start, lt: day.end } },
        { status: "seated" },
        { status: "booked", endsAt: { gt: now } },
      ],
    },
    select: { status: true, startsAt: true, endsAt: true },
  });
}
