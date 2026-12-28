import { Prisma, type Tx } from "@waldo/db";
import type { ExceptionsKey } from "../domain/cursor";
import type { DateRange, LocalDate } from "../domain/dates";
import { kindRank, type ExceptionKind } from "../domain/exceptions";
import { dayCondition } from "./money";

/**
 * The exceptions report's rows (EPIC-07/D11, D12): one `SELECT` per kind,
 * each giving the same columns, put together as one `UNION ALL` and paged
 * by keyset on `at` descending, then kind (in `EXCEPTION_KINDS` order),
 * then id descending. Read-only: the tables are `billing`'s, `service`'s,
 * `inn`'s and the audit log's. Each kind is dated as D3 says: by its bill's,
 * payment's or day's `businessDate`; a folio reversal by its
 * `businessDayId`'s, else the local date of `postedAt`.
 */

/** What one read covers: the range, the kinds (at least one) and the staff member. */
export interface ExceptionsFilter {
  range: DateRange;
  kinds: readonly ExceptionKind[];
  staffId: string | null;
}

/** One exception as the database gives it; the service names and labels it. */
export interface ExceptionRow {
  id: string;
  kind: ExceptionKind;
  rank: number;
  date: LocalDate;
  at: Date;
  staffId: string | null;
  staffName: string | null;
  amount: number | null;
  reason: string | null;
  billId: string | null;
  billNumber: number | null;
  tableLabel: string | null;
  tabName: string | null;
  folioId: string | null;
  guestName: string | null;
  roomNumber: string | null;
  item: string | null;
  approvedById: string | null;
  approvedByName: string | null;
  ownerId: string | null;
  ownerName: string | null;
  roundNumber: number | null;
  note: string | null;
  method: string | null;
  reference: string | null;
  reviewedById: string | null;
  reviewedByName: string | null;
  reviewedAt: Date | null;
  expectedCash: number | null;
  countedCash: number | null;
  reversedKind: "night" | "room_charge" | null;
  movedTo: string | null;
}

/** The columns every kind's `SELECT` gives, with their types, so the `UNION ALL` lines up. */
const COLUMNS = {
  id: "text",
  kind: "text",
  rank: "int",
  date: "text",
  at: "timestamptz",
  staffId: "uuid",
  amount: "int",
  reason: "text",
  billId: "uuid",
  billNumber: "int",
  tableLabel: "text",
  tabName: "text",
  folioId: "uuid",
  guestName: "text",
  roomNumber: "text",
  item: "text",
  approvedById: "uuid",
  ownerId: "uuid",
  roundNumber: "int",
  note: "text",
  method: "text",
  reference: "text",
  reviewedById: "uuid",
  reviewedAt: "timestamptz",
  expectedCash: "int",
  countedCash: "int",
  reversedKind: "text",
  movedTo: "text",
} as const;
type Column = keyof typeof COLUMNS;
type Values = Partial<Record<Column, Prisma.Sql>> & { id: Prisma.Sql; at: Prisma.Sql };

/**
 * One kind's `SELECT`: `values` for its columns (the rest `NULL`), `from`
 * ending in its `WHERE`, to which the staff filter is added.
 */
function kindSelect(
  kind: ExceptionKind,
  date: Prisma.Sql,
  staff: Prisma.Sql,
  values: Values,
  from: Prisma.Sql,
  filter: ExceptionsFilter,
): Prisma.Sql {
  const all: Partial<Record<Column, Prisma.Sql>> = {
    ...values,
    kind: Prisma.sql`${kind}`,
    rank: Prisma.sql`${kindRank(kind)}`,
    date: Prisma.sql`to_char(${date}, 'YYYY-MM-DD')`,
    staffId: staff,
  };
  const select = Prisma.join(
    (Object.keys(COLUMNS) as Column[]).map(
      (name) =>
        Prisma.sql`(${all[name] ?? Prisma.raw("NULL")})::${Prisma.raw(COLUMNS[name])} AS ${Prisma.raw(`"${name}"`)}`,
    ),
    ", ",
  );
  const byStaff = filter.staffId
    ? Prisma.sql`AND ${staff} = ${filter.staffId}::uuid`
    : Prisma.empty;
  return Prisma.sql`SELECT ${select} ${from} ${byStaff}`;
}

/** `d` is the bill's or payment's business day; the range is on its `businessDate` (D3). */
const BILL_FIELDS = {
  billId: Prisma.sql`b."id"`,
  billNumber: Prisma.sql`b."number"`,
  tableLabel: Prisma.sql`t."label"`,
  tabName: Prisma.sql`b."tabName"`,
};
const FOLIO_FIELDS = {
  folioId: Prisma.sql`f."id"`,
  guestName: Prisma.sql`g."fullName"`,
  roomNumber: Prisma.sql`rm."number"`,
};
/** The folio of `alias`'s `folioId`, with its booking's guest and room, for `folioLabel`. */
const folioJoins = (alias: string) => {
  const of = Prisma.raw(`"${alias}"`);
  return Prisma.sql`
    LEFT JOIN "Folio" f ON f."id" = ${of}."folioId"
    LEFT JOIN "Booking" bk ON bk."id" = f."bookingId"
    LEFT JOIN "Guest" g ON g."id" = bk."guestId"
    LEFT JOIN "Room" rm ON rm."id" = bk."roomId"`;
};

/** A date that is the business day's, else the venue's calendar date at `instant` (D3). */
const dayOrLocal = (instant: Prisma.Sql, timezone: string) =>
  Prisma.sql`COALESCE(d."businessDate", (${instant} AT TIME ZONE ${timezone})::date)`;
const inRange = (date: Prisma.Sql, range: DateRange) =>
  Prisma.sql`${date} BETWEEN ${range.from}::date AND ${range.to}::date`;

/** Discounts or comps: applied adjustments on paid bills (D11); open bills' can still be removed. */
function adjustments(kind: "discount" | "comp", filter: ExceptionsFilter): Prisma.Sql {
  const kinds =
    kind === "comp"
      ? Prisma.raw(`('comp')`)
      : Prisma.raw(`('discount_percent', 'discount_amount')`);
  return kindSelect(
    kind,
    Prisma.sql`d."businessDate"`,
    Prisma.sql`a."requestedById"`,
    {
      id: Prisma.sql`a."id"`,
      at: Prisma.sql`COALESCE(a."decidedAt", a."requestedAt")`,
      amount: Prisma.sql`a."amount"`,
      reason: Prisma.sql`a."reason"`,
      ...BILL_FIELDS,
      item: Prisma.sql`ri."itemName"`,
      // Set only by an admin's decision, so only for one that waited (EPIC-04/D5).
      approvedById: Prisma.sql`a."decidedById"`,
    },
    Prisma.sql`
      FROM "Adjustment" a
      JOIN "Bill" b ON b."id" = a."billId"
      JOIN "BusinessDay" d ON d."id" = b."businessDayId"
      LEFT JOIN "DiningTable" t ON t."id" = b."tableId"
      LEFT JOIN "RoundItem" ri ON ri."id" = a."roundItemId"
      WHERE ${dayCondition({ range: filter.range })}
        AND b."status" = 'paid' AND a."status" = 'applied' AND a."kind"::text IN ${kinds}`,
    filter,
  );
}

/**
 * Voided bills that kept a round (D11): drafts are deleted at void, so a
 * bill closed as "Left without ordering" has none and is not listed. The
 * amount is its approved and served lines less its applied adjustments.
 */
function voids(filter: ExceptionsFilter): Prisma.Sql {
  return kindSelect(
    "void",
    Prisma.sql`d."businessDate"`,
    Prisma.sql`b."voidedById"`,
    {
      id: Prisma.sql`b."id"`,
      at: Prisma.sql`COALESCE(b."closedAt", b."openedAt")`,
      amount: Prisma.sql`
        (SELECT COALESCE(SUM(ri."unitPrice" * ri."quantity"), 0) FROM "Round" r
           JOIN "RoundItem" ri ON ri."roundId" = r."id"
           WHERE r."billId" = b."id" AND r."status" IN ('approved', 'served'))
        - (SELECT COALESCE(SUM(a."amount"), 0) FROM "Adjustment" a
             WHERE a."billId" = b."id" AND a."status" = 'applied')`,
      reason: Prisma.sql`b."voidReason"`,
      ...BILL_FIELDS,
      ownerId: Prisma.sql`b."ownerId"`,
    },
    Prisma.sql`
      FROM "Bill" b
      JOIN "BusinessDay" d ON d."id" = b."businessDayId"
      LEFT JOIN "DiningTable" t ON t."id" = b."tableId"
      WHERE ${dayCondition({ range: filter.range })}
        AND b."status" = 'voided'
        AND EXISTS (SELECT 1 FROM "Round" r WHERE r."billId" = b."id")`,
    filter,
  );
}

/**
 * Rejected rounds from their `round.rejected` entries (D11): a round sent
 * again loses its rejection, so only the entry keeps it. Dated by the
 * bill's day (D3); a round deleted since (a draft again when its bill was
 * voided) has no bill, and is dated by the entry's `at`.
 */
function rejectedRounds(filter: ExceptionsFilter, timezone: string): Prisma.Sql {
  const date = dayOrLocal(Prisma.sql`e."at"`, timezone);
  return kindSelect(
    "rejected_round",
    date,
    Prisma.sql`e."actorId"`,
    {
      id: Prisma.sql`e."id"`,
      at: Prisma.sql`e."at"`,
      reason: Prisma.sql`e."after"->>'reason'`,
      note: Prisma.sql`e."after"->>'note'`,
      roundNumber: Prisma.sql`r."seq"`,
      ...BILL_FIELDS,
      ownerId: Prisma.sql`b."ownerId"`,
    },
    Prisma.sql`
      FROM "AuditEntry" e
      LEFT JOIN "Round" r ON r."id"::text = e."entityId"
      LEFT JOIN "Bill" b ON b."id" = r."billId"
      LEFT JOIN "BusinessDay" d ON d."id" = b."businessDayId"
      LEFT JOIN "DiningTable" t ON t."id" = b."tableId"
      WHERE e."action" = 'round.rejected' AND e."entityType" = 'round'
        AND ${inRange(date, filter.range)}`,
    filter,
  );
}

/**
 * Manual payments (`entry = manual`, or `pos` with a `manualReason`,
 * EPIC-04/D10) or overpayments, on bills and folios (D11), by the
 * payment's business day.
 */
function payments(kind: "manual_payment" | "overpayment", filter: ExceptionsFilter): Prisma.Sql {
  const which =
    kind === "manual_payment"
      ? Prisma.sql`(p."entry" = 'manual' OR (p."entry" = 'pos' AND p."manualReason" IS NOT NULL))`
      : Prisma.sql`p."isOverpayment" = true`;
  return kindSelect(
    kind,
    Prisma.sql`d."businessDate"`,
    Prisma.sql`p."takenById"`,
    {
      id: Prisma.sql`p."id"`,
      at: Prisma.sql`p."at"`,
      amount: Prisma.sql`p."amount" + p."tip"`,
      reason: Prisma.sql`p."manualReason"`,
      ...BILL_FIELDS,
      ...FOLIO_FIELDS,
      method: Prisma.sql`p."method"`,
      reference: Prisma.sql`p."reference"`,
      reviewedById: Prisma.sql`p."reviewedById"`,
      reviewedAt: Prisma.sql`p."reviewedAt"`,
    },
    Prisma.sql`
      FROM "Payment" p
      JOIN "BusinessDay" d ON d."id" = p."businessDayId"
      LEFT JOIN "BillPart" bp ON bp."id" = p."billPartId"
      LEFT JOIN "Bill" b ON b."id" = bp."billId"
      LEFT JOIN "DiningTable" t ON t."id" = b."tableId"
      ${folioJoins("p")}
      WHERE ${dayCondition({ range: filter.range })} AND ${which}`,
    filter,
  );
}

/** Closed days whose drawer was short or over (D11), signed: negative is short. */
function cashDifferences(filter: ExceptionsFilter): Prisma.Sql {
  return kindSelect(
    "cash_difference",
    Prisma.sql`d."businessDate"`,
    Prisma.sql`d."closedById"`,
    {
      id: Prisma.sql`d."id"`,
      at: Prisma.sql`COALESCE(d."closedAt", d."openedAt")`,
      amount: Prisma.sql`d."cashDifference"`,
      reason: Prisma.sql`d."closeNote"`,
      expectedCash: Prisma.sql`d."expectedCash"`,
      countedCash: Prisma.sql`d."countedCash"`,
    },
    Prisma.sql`
      FROM "BusinessDay" d
      WHERE ${dayCondition({ range: filter.range })}
        AND d."status" = 'closed' AND d."cashDifference" <> 0`,
    filter,
  );
}

/**
 * Folio `reversal` lines (D11) with the line reversed. A room charge moved
 * to another room (EPIC-06/D18) was posted there in the same transaction,
 * so the room it went to is the first other folio's line for that payment
 * posted from the reversal on (a charge moved twice has one per move).
 */
function folioReversals(filter: ExceptionsFilter, timezone: string): Prisma.Sql {
  const date = dayOrLocal(Prisma.sql`rv."postedAt"`, timezone);
  return kindSelect(
    "folio_reversal",
    date,
    Prisma.sql`rv."postedById"`,
    {
      id: Prisma.sql`rv."id"`,
      at: Prisma.sql`rv."postedAt"`,
      amount: Prisma.sql`o."amount"`,
      reason: Prisma.sql`rv."reason"`,
      ...FOLIO_FIELDS,
      reversedKind: Prisma.sql`o."kind"`,
      movedTo: Prisma.sql`
        (SELECT mr."number" FROM "FolioLine" m
           JOIN "Folio" mf ON mf."id" = m."folioId"
           JOIN "Booking" mb ON mb."id" = mf."bookingId"
           JOIN "Room" mr ON mr."id" = mb."roomId"
           WHERE o."kind" = 'room_charge' AND m."kind" = 'room_charge'
             AND m."paymentId" = o."paymentId" AND m."folioId" <> rv."folioId"
             AND m."postedAt" >= rv."postedAt"
           ORDER BY m."postedAt", m."id" LIMIT 1)`,
    },
    Prisma.sql`
      FROM "FolioLine" rv
      JOIN "FolioLine" o ON o."id" = rv."reversesId"
      LEFT JOIN "BusinessDay" d ON d."id" = rv."businessDayId"
      ${folioJoins("rv")}
      WHERE rv."kind" = 'reversal' AND ${inRange(date, filter.range)}`,
    filter,
  );
}

/** Every kind of the filter as one `UNION ALL` (D12). */
function exceptionsSql(filter: ExceptionsFilter, timezone: string): Prisma.Sql {
  const parts = filter.kinds.map((kind) => {
    switch (kind) {
      case "discount":
      case "comp":
        return adjustments(kind, filter);
      case "void":
        return voids(filter);
      case "rejected_round":
        return rejectedRounds(filter, timezone);
      case "manual_payment":
      case "overpayment":
        return payments(kind, filter);
      case "cash_difference":
        return cashDifferences(filter);
      case "folio_reversal":
        return folioReversals(filter, timezone);
    }
  });
  return Prisma.join(parts, " UNION ALL ");
}

/** After `key` in D12's order: `at` descending, then kind ascending, then id descending. */
function afterKey(key: ExceptionsKey): Prisma.Sql {
  const at = Prisma.sql`${key.at.toISOString()}::timestamptz`;
  const rank = kindRank(key.kind);
  return Prisma.sql`(x."at" < ${at} OR (x."at" = ${at} AND (x."rank" > ${rank}
    OR (x."rank" = ${rank} AND x."id" COLLATE "C" < ${key.id}))))`;
}

/**
 * The rows of the filter in D12's order, after `after` when given, at most
 * `limit` (a page reads `REPORT_PAGE_SIZE + 1`, an export
 * `MAX_EXPORT_ROWS + 1`), with the staff, approver, owner and reviewer
 * named by their current names.
 */
export async function exceptionRows(
  db: Tx,
  filter: ExceptionsFilter,
  timezone: string,
  page: { after: ExceptionsKey | null; limit: number },
): Promise<ExceptionRow[]> {
  if (filter.kinds.length === 0) return [];
  const after = page.after ? Prisma.sql`WHERE ${afterKey(page.after)}` : Prisma.empty;
  return db.$queryRaw<ExceptionRow[]>`
    WITH x AS (${exceptionsSql(filter, timezone)})
    SELECT x.*, su."name" AS "staffName", ap."name" AS "approvedByName",
           ow."name" AS "ownerName", rw."name" AS "reviewedByName"
    FROM x
    LEFT JOIN "User" su ON su."id" = x."staffId"
    LEFT JOIN "User" ap ON ap."id" = x."approvedById"
    LEFT JOIN "User" ow ON ow."id" = x."ownerId"
    LEFT JOIN "User" rw ON rw."id" = x."reviewedById"
    ${after}
    ORDER BY x."at" DESC, x."rank" ASC, x."id" COLLATE "C" DESC
    LIMIT ${page.limit}`;
}

/** Each kind's count and Σ amount over the whole filter, unpaged (D11). */
export async function exceptionTotals(
  db: Tx,
  filter: ExceptionsFilter,
  timezone: string,
): Promise<Map<ExceptionKind, { count: number; amount: number }>> {
  if (filter.kinds.length === 0) return new Map();
  const rows = await db.$queryRaw<{ kind: ExceptionKind; count: bigint; amount: bigint }[]>`
    WITH x AS (${exceptionsSql(filter, timezone)})
    SELECT x."kind", COUNT(*)::bigint AS "count", COALESCE(SUM(x."amount"), 0)::bigint AS "amount"
    FROM x GROUP BY x."kind"`;
  return new Map(
    rows.map((row) => [row.kind, { count: Number(row.count), amount: Number(row.amount) }]),
  );
}
