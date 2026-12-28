import { Prisma, type Db, type Tx } from "@waldo/db";
import type { DateRange, LocalDate } from "../domain/dates";
import {
  countedBillPaymentsSql,
  receivedPaymentsSql,
  roomNightsSql,
  type DayFilter,
} from "./money";

/**
 * The revenue report's reads (EPIC-07/D5, D8, D9, D14), composed from
 * `money.ts`'s counted payments, room nights and money received, so what
 * counts is said once (D4). Read-only.
 *
 * Sums are `bigint` in SQL and numbers here: a year of santim passes
 * `int4`'s 2,147,483,647.
 */

const toNumber = (value: bigint | number | null): number => Number(value ?? 0);

/**
 * The station split in SQL (D5): each counted bill's amount on a business
 * date, shared among the lines of its `served` rounds as `allocate` shares
 * it. A line's net is `unitPrice × quantity` less its applied item
 * adjustments' stored amounts; each line gets `floor(amount × net / Σ net)`
 * (every line alike when Σ net is 0), and the santim left over go one each
 * to the largest remainders, ties by line id. One row per line: `billId`,
 * `businessDate`, `lineId`, `menuItemId`, `itemName`, `station`, `quantity`,
 * `amount`.
 *
 * A bill's payments are all on one business day, since a day cannot close
 * while a bill is open (EPIC-04/D7); grouping by date as well keeps each
 * date's split exact all the same.
 */
export function allocatedLinesSql(filter: DayFilter): Prisma.Sql {
  return Prisma.sql`
    WITH counted AS (${countedBillPaymentsSql(filter)}),
    bills AS (
      SELECT "billId", "businessDate", SUM("amount")::bigint AS "amount"
      FROM counted GROUP BY "billId", "businessDate"
    ),
    -- The applied item adjustments of the counted bills, once, through
    -- "Adjustment"("billId"): a lookup per line costs a year's report a second.
    adjusted AS (
      SELECT a."roundItemId", SUM(a."amount")::bigint AS "amount"
      FROM "Adjustment" a
      WHERE a."billId" IN (SELECT "billId" FROM bills)
        AND a."status" = 'applied' AND a."roundItemId" IS NOT NULL
      GROUP BY a."roundItemId"
    ),
    lines AS (
      SELECT b."billId", b."businessDate", b."amount", ri."id" AS "lineId", ri."menuItemId",
             ri."itemName", ri."station"::text AS "station", ri."quantity",
             GREATEST(ri."unitPrice"::bigint * ri."quantity" - COALESCE(adj."amount", 0), 0) AS "net"
      FROM bills b
      JOIN "Round" r ON r."billId" = b."billId" AND r."status" = 'served'
      JOIN "RoundItem" ri ON ri."roundId" = r."id"
      LEFT JOIN adjusted adj ON adj."roundItemId" = ri."id"
    ),
    weighted AS (
      SELECT *,
             CASE WHEN SUM("net") OVER bill > 0 THEN "net" ELSE 1 END AS "weight",
             (CASE WHEN SUM("net") OVER bill > 0 THEN SUM("net") OVER bill
                   ELSE COUNT(*) OVER bill END)::bigint AS "weightSum"
      FROM lines
      WINDOW bill AS (PARTITION BY "billId", "businessDate")
    ),
    floored AS (
      SELECT *,
             CASE WHEN "amount" * "weight" >= 0 THEN ("amount" * "weight") / "weightSum"
                  ELSE -((-("amount" * "weight") + "weightSum" - 1) / "weightSum") END AS "floor"
      FROM weighted
    ),
    ranked AS (
      SELECT *,
             "amount" * "weight" - "floor" * "weightSum" AS "remainder",
             "amount" - SUM("floor") OVER (PARTITION BY "billId", "businessDate") AS "left",
             ROW_NUMBER() OVER (
               PARTITION BY "billId", "businessDate"
               ORDER BY "amount" * "weight" - "floor" * "weightSum" DESC, "lineId"
             ) AS "rank"
      FROM floored
    )
    SELECT "billId", "businessDate", "lineId", "menuItemId", "itemName", "station", "quantity",
           ("floor" + CASE WHEN "rank" <= "left" THEN 1 ELSE 0 END)::bigint AS "amount"
    FROM ranked`;
}

/** One line's share of its bill (D5), for checks against `allocate`. */
export interface LineShare {
  billId: string;
  lineId: string;
  amount: number;
}

/** Every counted line's share of its bill (D5). */
export async function lineShares(db: Db | Tx, filter: DayFilter): Promise<LineShare[]> {
  const rows = await db.$queryRaw<{ billId: string; lineId: string; amount: bigint }[]>`
    SELECT "billId", "lineId", "amount" FROM (${allocatedLinesSql(filter)}) shares
    ORDER BY "billId", "lineId"`;
  return rows.map((row) => ({ ...row, amount: toNumber(row.amount) }));
}

/** Bar and kitchen of each business date (D5, D8's `byDay`); dates with none are left out. */
export async function stationsByDate(
  db: Db | Tx,
  filter: DayFilter,
): Promise<{ date: LocalDate; bar: number; kitchen: number }[]> {
  const rows = await db.$queryRaw<{ date: LocalDate; bar: bigint; kitchen: bigint }[]>`
    SELECT "businessDate" AS "date",
           COALESCE(SUM("amount") FILTER (WHERE "station" = 'bar'), 0)::bigint AS "bar",
           COALESCE(SUM("amount") FILTER (WHERE "station" = 'kitchen'), 0)::bigint AS "kitchen"
    FROM (${allocatedLinesSql(filter)}) shares
    GROUP BY "businessDate" ORDER BY "businessDate"`;
  return rows.map((row) => ({
    date: row.date,
    bar: toNumber(row.bar),
    kitchen: toNumber(row.kitchen),
  }));
}

/**
 * The station split's two figures from one pass over the lines (D5, D8):
 * bar and kitchen of each business date, and the `limit` items with the most
 * units on counted bills, with their allocated amount, named by the newest
 * line's `itemName` (line ids are UUIDv7, so the greatest is the newest),
 * ties by amount, then name. `allocatedLinesSql` is the costliest read of
 * the report, so the report runs it once (EPIC-07/D15).
 */
export async function allocatedTotals(
  db: Db | Tx,
  filter: DayFilter,
  limit: number,
): Promise<{
  stations: { date: LocalDate; bar: number; kitchen: number }[];
  sellers: { menuItemId: string; name: string; units: number; amount: number }[];
}> {
  const rows = await db.$queryRaw<
    {
      byDate: boolean;
      date: LocalDate | null;
      bar: bigint | null;
      kitchen: bigint | null;
      menuItemId: string | null;
      name: string | null;
      units: bigint | null;
      amount: bigint | null;
    }[]
  >`
    WITH shares AS MATERIALIZED (${allocatedLinesSql(filter)}),
    stations AS (
      SELECT "businessDate" AS "date",
             COALESCE(SUM("amount") FILTER (WHERE "station" = 'bar'), 0)::bigint AS "bar",
             COALESCE(SUM("amount") FILTER (WHERE "station" = 'kitchen'), 0)::bigint AS "kitchen"
      FROM shares GROUP BY "businessDate"
    ),
    -- The newest line of each item by its id (no max(uuid); lowercase hex
    -- text sorts as the uuid does), its name read by primary key.
    items AS (
      SELECT "menuItemId", MAX("lineId"::text)::uuid AS "newestId",
             SUM("quantity")::bigint AS "units", SUM("amount")::bigint AS "amount"
      FROM shares GROUP BY "menuItemId"
    ),
    sellers AS (
      SELECT i."menuItemId", ri."itemName" AS "name", i."units", i."amount"
      FROM items i JOIN "RoundItem" ri ON ri."id" = i."newestId"
      ORDER BY "units" DESC, "amount" DESC, "name", "menuItemId"
      LIMIT ${limit}
    )
    SELECT * FROM (
      SELECT true AS "byDate", "date", "bar", "kitchen", NULL::uuid AS "menuItemId", NULL::text AS "name",
             NULL::bigint AS "units", NULL::bigint AS "amount", 0 AS "position"
      FROM stations
      UNION ALL
      SELECT false, NULL, NULL, NULL, "menuItemId", "name", "units", "amount",
             ROW_NUMBER() OVER (ORDER BY "units" DESC, "amount" DESC, "name", "menuItemId")::int
      FROM sellers
    ) totals
    ORDER BY "byDate" DESC, "date", "position"`;
  return {
    stations: rows
      .filter((row) => row.byDate)
      .map((row) => ({ date: row.date!, bar: toNumber(row.bar), kitchen: toNumber(row.kitchen) })),
    sellers: rows
      .filter((row) => !row.byDate)
      .map((row) => ({
        menuItemId: row.menuItemId!,
        name: row.name!,
        units: toNumber(row.units),
        amount: toNumber(row.amount),
      })),
  };
}

/** Food and drink and tips of each business date (D4); dates with none are left out. */
export async function countedByDate(
  db: Db | Tx,
  filter: DayFilter,
): Promise<{ date: LocalDate; amount: number; tips: number }[]> {
  const rows = await db.$queryRaw<{ date: LocalDate; amount: bigint; tips: bigint }[]>`
    SELECT "businessDate" AS "date", SUM("amount")::bigint AS "amount", SUM("tip")::bigint AS "tips"
    FROM (${countedBillPaymentsSql(filter)}) counted
    GROUP BY "businessDate" ORDER BY "businessDate"`;
  return rows.map((row) => ({
    date: row.date,
    amount: toNumber(row.amount),
    tips: toNumber(row.tips),
  }));
}

/** Room-night revenue and nights of each night's date (D4); dates with none are left out. */
export async function roomNightsByDate(
  db: Db | Tx,
  range: DateRange,
): Promise<{ date: LocalDate; amount: number; nights: number }[]> {
  const rows = await db.$queryRaw<{ date: LocalDate; amount: bigint; nights: bigint }[]>`
    SELECT "nightDate" AS "date", SUM("amount")::bigint AS "amount", COUNT(*)::bigint AS "nights"
    FROM (${roomNightsSql(range)}) nights
    GROUP BY "nightDate" ORDER BY "nightDate"`;
  return rows.map((row) => ({
    date: row.date,
    amount: toNumber(row.amount),
    nights: toNumber(row.nights),
  }));
}

/** Food and drink plus room nights of the range (D4), for `previous`. */
export async function revenueTotal(db: Db | Tx, range: DateRange): Promise<number> {
  const [row] = await db.$queryRaw<{ amount: bigint }[]>`
    SELECT (
      (SELECT COALESCE(SUM("amount"), 0) FROM (${countedBillPaymentsSql({ range })}) counted)
      + (SELECT COALESCE(SUM("amount"), 0) FROM (${roomNightsSql(range)}) nights)
    )::bigint AS "amount"`;
  return toNumber(row?.amount ?? 0);
}

/** A bill owner as a report names them (D8): the account's name now, its role, whether deactivated. */
export interface OwnerAmount {
  id: string;
  name: string;
  roleKey: string;
  roleName: string;
  deactivated: boolean;
  amount: number;
}

/** Each owner's counted amount (D5), largest first, then by name. */
export async function amountsByOwner(db: Db | Tx, filter: DayFilter): Promise<OwnerAmount[]> {
  const rows = await db.$queryRaw<(Omit<OwnerAmount, "amount"> & { amount: bigint })[]>`
    SELECT u."id", u."name", r."key" AS "roleKey", r."name"::text AS "roleName",
           u."banned" AS "deactivated", SUM(counted."amount")::bigint AS "amount"
    FROM (${countedBillPaymentsSql(filter)}) counted
    JOIN "User" u ON u."id" = counted."ownerId"
    JOIN "Role" r ON r."key" = u."role"
    GROUP BY u."id", u."name", r."key", r."name", u."banned"
    ORDER BY "amount" DESC, u."name", u."id"`;
  return rows.map((row) => ({ ...row, amount: toNumber(row.amount) }));
}

/**
 * Each section's counted amount (D5), by its table's section as it is now,
 * removed ones included; `id` `null` for bills with no table (the tabs).
 * Largest first, then by name.
 */
export async function amountsBySection(
  db: Db | Tx,
  filter: DayFilter,
): Promise<{ id: string | null; name: string | null; removed: boolean; amount: number }[]> {
  const rows = await db.$queryRaw<
    { id: string | null; name: string | null; removed: boolean; amount: bigint }[]
  >`
    SELECT s."id", s."name"::text AS "name", (s."removedAt" IS NOT NULL) AS "removed",
           SUM(counted."amount")::bigint AS "amount"
    FROM (${countedBillPaymentsSql(filter)}) counted
    LEFT JOIN "DiningTable" t ON t."id" = counted."tableId"
    LEFT JOIN "Section" s ON s."id" = t."sectionId"
    GROUP BY s."id", s."name", s."removedAt"
    ORDER BY "amount" DESC, s."name" NULLS LAST, s."id"`;
  return rows.map((row) => ({ ...row, amount: toNumber(row.amount) }));
}

/**
 * Money received of each business date by method (D9, for the export):
 * overpayments left out, `room` too; and the counted `room` payments,
 * charged to rooms, under the method `room`.
 */
export async function receivedByDate(
  db: Db | Tx,
  filter: DayFilter,
): Promise<{ date: LocalDate; method: string; amount: number }[]> {
  const rows = await db.$queryRaw<{ date: LocalDate; method: string; amount: bigint }[]>`
    SELECT "businessDate" AS "date", "method", SUM("amount")::bigint AS "amount"
    FROM (${receivedPaymentsSql(filter)}) received
    WHERE NOT "isOverpayment"
    GROUP BY "businessDate", "method"
    UNION ALL
    SELECT "businessDate", 'room', SUM("amount")::bigint
    FROM (${countedBillPaymentsSql(filter)}) counted
    WHERE "method" = 'room'
    GROUP BY "businessDate"`;
  return rows.map((row) => ({ ...row, amount: toNumber(row.amount) }));
}
