import type { StockMovementKind } from "@waldo/contracts";
import { Prisma, type Db, type Tx } from "@waldo/db";
import type { StockCursorKey } from "../domain/cursor";

type Station = "bar" | "kitchen";

/** One row of an item's history (EPIC-09/D14), with what labels it. */
export interface HistoryRow {
  /** The `BigInt` id, as a string of digits. */
  id: string;
  at: Date;
  kind: StockMovementKind;
  quantity: number;
  /** `onHand` once this row and every older one had happened. */
  balanceAfter: number;
  reason: string | null;
  ticket: { id: string; station: Station; number: number } | null;
  actor: { id: string; name: string };
  /** The business day's date, or `null` outside a day. */
  businessDate: Date | null;
}

interface RawHistoryRow {
  id: bigint;
  at: Date;
  kind: StockMovementKind;
  quantity: number;
  balanceAfter: bigint | number;
  reason: string | null;
  ticketId: string | null;
  ticketStation: Station | null;
  ticketNumber: number | null;
  actorId: string;
  actorName: string;
  businessDate: Date | null;
}

/**
 * Up to `limit` of `stockItemId`'s movements older than `after` (all of
 * them without it), newest first by `at` then `id`, on the
 * `(stockItemId, at)` index, and of `kinds` only when given (D14).
 *
 * `balanceAfter` is the item's `onHand` less every newer movement of any
 * kind, worked out in this one statement, so it reads `onHand` and the
 * movements from the same snapshot: the first row of the first page always
 * equals `onHand`, and the rows always add up to it. The sum of everything
 * newer than the page is one range over the index; within the page's span
 * (from `after` down to its last row, every kind) a running sum gives each
 * row's own.
 */
export async function historyRows(
  db: Db | Tx,
  stockItemId: string,
  after: StockCursorKey | null,
  kinds: readonly StockMovementKind[],
  limit: number,
): Promise<HistoryRow[]> {
  const item = Prisma.sql`${stockItemId}::uuid`;
  const older = after
    ? Prisma.sql`AND (m.at, m.id) < (${after.at}::timestamptz, ${after.id}::bigint)`
    : Prisma.empty;
  const ofKinds =
    kinds.length > 0
      ? Prisma.sql`AND m.kind::text IN (${Prisma.join(kinds.map((kind) => Prisma.sql`${kind}`))})`
      : Prisma.empty;
  const newer = after
    ? Prisma.sql`AND (n.at, n.id) >= (${after.at}::timestamptz, ${after.id}::bigint)`
    : Prisma.sql`AND false`;

  const rows = await db.$queryRaw<RawHistoryRow[]>`
    WITH page AS (
      SELECT m.id, m.at
      FROM "StockMovement" m
      WHERE m."stockItemId" = ${item} ${older} ${ofKinds}
      ORDER BY m.at DESC, m.id DESC
      LIMIT ${limit}
    ),
    bottom AS (
      SELECT at, id FROM page ORDER BY at ASC, id ASC LIMIT 1
    ),
    span AS (
      SELECT m.id,
        SUM(m.quantity) OVER (ORDER BY m.at DESC, m.id DESC ROWS UNBOUNDED PRECEDING)
          - m.quantity AS "newerInSpan"
      FROM "StockMovement" m, bottom b
      WHERE m."stockItemId" = ${item} ${older}
        AND (m.at, m.id) >= (b.at, b.id)
    ),
    base AS (
      SELECT
        (SELECT "onHand" FROM "StockItem" WHERE id = ${item})
        - COALESCE(
            (SELECT SUM(n.quantity) FROM "StockMovement" n
              WHERE n."stockItemId" = ${item} ${newer}),
            0
          ) AS "onHandAbove"
    )
    SELECT
      m.id,
      m.at,
      m.kind,
      m.quantity,
      base."onHandAbove" - span."newerInSpan" AS "balanceAfter",
      m.reason,
      m."ticketId",
      t.station AS "ticketStation",
      t.number AS "ticketNumber",
      m."actorId",
      u.name AS "actorName",
      d."businessDate"
    FROM page
    JOIN "StockMovement" m ON m.id = page.id
    JOIN span ON span.id = page.id
    CROSS JOIN base
    JOIN "User" u ON u.id = m."actorId"
    LEFT JOIN "Ticket" t ON t.id = m."ticketId"
    LEFT JOIN "BusinessDay" d ON d.id = m."businessDayId"
    ORDER BY m.at DESC, m.id DESC`;

  return rows.map((row) => ({
    id: row.id.toString(),
    at: row.at,
    kind: row.kind,
    quantity: row.quantity,
    balanceAfter: Number(row.balanceAfter),
    reason: row.reason,
    ticket:
      row.ticketId && row.ticketStation && row.ticketNumber !== null
        ? { id: row.ticketId, station: row.ticketStation, number: row.ticketNumber }
        : null,
    actor: { id: row.actorId, name: row.actorName },
    businessDate: row.businessDate,
  }));
}
