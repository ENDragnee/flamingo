import { RECEIVED_METHODS, type MoneyReceived, type PaymentMethod } from "@waldo/contracts";
import { Prisma, type Db, type Tx } from "@waldo/db";
import type { DateRange, LocalDate } from "../domain/dates";

/**
 * What money counts (EPIC-07/D4, D9), once, as SQL the lanes compose: every
 * report, the dashboard and the exports use these, so they always agree.
 * Each `…Sql` is a whole `SELECT` to use as a CTE or a subquery; the
 * functions below run them for the common totals. Read-only.
 *
 * - A **counted bill payment** is a `Payment` on a bill part of a `paid`
 *   bill, not an overpayment, and, for method `room`, only while one of its
 *   `room_charge` folio lines is not reversed: a charge moved to another
 *   room still counts once; one reversed with no new room is written off,
 *   amount and tip (D4). Food and drink is Σ `amount`, tips Σ `tip`, on the
 *   payment's business day's `businessDate`.
 * - **Room nights** are folio `night` lines with no reversal, by
 *   `nightDate`; a reversed night counts on no date.
 * - **Money received** is every payment of the days, on bills and folios,
 *   `room` left out, overpayments apart (D9).
 */

/** Which business days a figure is for: a range of `businessDate`s (D3), or given days. */
export type DayFilter = { range: DateRange } | { dayIds: readonly string[] };

/** The condition on `"BusinessDay" d` for `filter`. */
export function dayCondition(filter: DayFilter, alias = "d"): Prisma.Sql {
  const day = Prisma.raw(`"${alias}"`);
  if ("range" in filter) {
    return Prisma.sql`${day}."businessDate" BETWEEN ${filter.range.from}::date AND ${filter.range.to}::date`;
  }
  if (filter.dayIds.length === 0) return Prisma.sql`FALSE`;
  return Prisma.sql`${day}."id" IN (${Prisma.join(filter.dayIds.map((id) => Prisma.sql`${id}::uuid`))})`;
}

/**
 * The condition on `"Payment" p` that a `room` payment still has an
 * unreversed `room_charge` line (D4). Other methods pass.
 */
export const ROOM_CHARGE_STANDS = Prisma.sql`(
  p."method" <> 'room'
  OR EXISTS (
    SELECT 1 FROM "FolioLine" fl
    WHERE fl."paymentId" = p."id" AND fl."kind" = 'room_charge'
      AND NOT EXISTS (SELECT 1 FROM "FolioLine" rv WHERE rv."reversesId" = fl."id")
  )
)`;

/**
 * Counted bill payments of the days (D4), one row each: `paymentId`,
 * `billId`, `billPartId`, `ownerId`, `tableId`, `businessDayId`,
 * `businessDate` ("YYYY-MM-DD"), `method`, `amount`, `tip`, `takenById`, `at`.
 */
export function countedBillPaymentsSql(filter: DayFilter): Prisma.Sql {
  return Prisma.sql`
    SELECT p."id" AS "paymentId", b."id" AS "billId", p."billPartId", b."ownerId", b."tableId",
           p."businessDayId", to_char(d."businessDate", 'YYYY-MM-DD') AS "businessDate",
           p."method"::text AS "method", p."amount", p."tip", p."takenById", p."at"
    FROM "BusinessDay" d
    JOIN "Payment" p ON p."businessDayId" = d."id"
    JOIN "BillPart" bp ON bp."id" = p."billPartId"
    JOIN "Bill" b ON b."id" = bp."billId"
    WHERE ${dayCondition(filter)}
      AND b."status" = 'paid'
      AND p."isOverpayment" = false
      AND ${ROOM_CHARGE_STANDS}`;
}

/**
 * Room nights in the range (D4), one row each: `lineId`, `folioId`,
 * `nightDate` ("YYYY-MM-DD"), `amount`. A reversed night is left out.
 */
export function roomNightsSql(range: DateRange): Prisma.Sql {
  return Prisma.sql`
    SELECT n."id" AS "lineId", n."folioId", to_char(n."nightDate", 'YYYY-MM-DD') AS "nightDate", n."amount"
    FROM "FolioLine" n
    WHERE n."kind" = 'night'
      AND n."nightDate" BETWEEN ${range.from}::date AND ${range.to}::date
      AND NOT EXISTS (SELECT 1 FROM "FolioLine" rv WHERE rv."reversesId" = n."id")`;
}

/**
 * Money received on the days (D9), one row per payment, `room` left out:
 * `paymentId`, `method`, `amount`, `tip`, `isOverpayment`, `businessDayId`,
 * `businessDate`, `billPartId`, `folioId`.
 */
export function receivedPaymentsSql(filter: DayFilter): Prisma.Sql {
  return Prisma.sql`
    SELECT p."id" AS "paymentId", p."method"::text AS "method", p."amount", p."tip", p."isOverpayment",
           p."businessDayId", to_char(d."businessDate", 'YYYY-MM-DD') AS "businessDate",
           p."billPartId", p."folioId"
    FROM "BusinessDay" d
    JOIN "Payment" p ON p."businessDayId" = d."id"
    WHERE ${dayCondition(filter)} AND p."method" <> 'room'`;
}

export interface CountedBillPayment {
  paymentId: string;
  billId: string;
  billPartId: string;
  ownerId: string;
  tableId: string | null;
  businessDayId: string;
  businessDate: LocalDate;
  method: PaymentMethod;
  amount: number;
  tip: number;
  takenById: string;
  at: Date;
}

/** The counted bill payments themselves, oldest first; for small reads and checks. */
export function countedBillPayments(db: Db | Tx, filter: DayFilter): Promise<CountedBillPayment[]> {
  return db.$queryRaw<CountedBillPayment[]>`
    SELECT * FROM (${countedBillPaymentsSql(filter)}) counted ORDER BY "at", "paymentId"`;
}

/** Food-and-drink revenue and tips of the days (D4): Σ `amount` and Σ `tip` of the counted payments. */
export async function countedBillTotals(
  db: Db | Tx,
  filter: DayFilter,
): Promise<{ amount: number; tips: number; count: number }> {
  const [row] = await db.$queryRaw<{ amount: bigint; tips: bigint; count: number }[]>`
    SELECT COALESCE(SUM("amount"), 0)::bigint AS "amount", COALESCE(SUM("tip"), 0)::bigint AS "tips",
           COUNT(*)::int AS "count"
    FROM (${countedBillPaymentsSql(filter)}) counted`;
  return row
    ? { amount: Number(row.amount), tips: Number(row.tips), count: row.count }
    : { amount: 0, tips: 0, count: 0 };
}

/** Room-night revenue and the nights sold in the range (D4). */
export async function roomNightTotals(
  db: Db | Tx,
  range: DateRange,
): Promise<{ amount: number; nights: number }> {
  const [row] = await db.$queryRaw<{ amount: bigint; nights: number }[]>`
    SELECT COALESCE(SUM("amount"), 0)::bigint AS "amount", COUNT(*)::int AS "nights"
    FROM (${roomNightsSql(range)}) nights`;
  return row ? { amount: Number(row.amount), nights: row.nights } : { amount: 0, nights: 0 };
}

/**
 * Money received by method (D9): every method of `RECEIVED_METHODS`,
 * zero-filled, overpayments apart, and what was charged to rooms (the
 * counted `room` payments).
 */
export async function moneyReceived(db: Db | Tx, filter: DayFilter): Promise<MoneyReceived> {
  // One after the other: a snapshot's transaction runs one statement at a time.
  const sums = await db.$queryRaw<
    { method: string; isOverpayment: boolean; amount: bigint; tips: bigint; count: number }[]
  >`
    SELECT "method", "isOverpayment", COALESCE(SUM("amount"), 0)::bigint AS "amount",
           COALESCE(SUM("tip"), 0)::bigint AS "tips", COUNT(*)::int AS "count"
    FROM (${receivedPaymentsSql(filter)}) received
    GROUP BY "method", "isOverpayment"`;
  // Sums are bigint in SQL: a year of money passes the int range (about 21.47M ETB).
  const byMethod = sums.map((row) => ({
    ...row,
    amount: Number(row.amount),
    tips: Number(row.tips),
  }));
  const [rooms] = await db.$queryRaw<{ amount: bigint; count: number }[]>`
    SELECT COALESCE(SUM("amount"), 0)::bigint AS "amount", COUNT(*)::int AS "count"
    FROM (${countedBillPaymentsSql(filter)}) counted
    WHERE "method" = 'room'`;
  const regular = byMethod.filter((row) => !row.isOverpayment);
  const over = byMethod.filter((row) => row.isOverpayment);
  return {
    methods: RECEIVED_METHODS.map((method) => {
      const row = regular.find((candidate) => candidate.method === method);
      return { method, amount: row?.amount ?? 0, tips: row?.tips ?? 0, count: row?.count ?? 0 };
    }),
    overpayments: {
      amount: over.reduce((sum, row) => sum + row.amount, 0),
      tips: over.reduce((sum, row) => sum + row.tips, 0),
      count: over.reduce((sum, row) => sum + row.count, 0),
    },
    chargedToRooms: { amount: Number(rooms?.amount ?? 0), count: rooms?.count ?? 0 },
  };
}
