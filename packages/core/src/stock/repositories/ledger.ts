import { Prisma, type Tx } from "@waldo/db";

/** One row of the ledger as `applyMovements` writes it (EPIC-09/D1). */
export interface MovementRow {
  stockItemId: string;
  kind: "receive" | "consume" | "waste" | "count_adjust" | "reverse";
  /** Signed base units (`stock_movement_sign`). */
  quantity: number;
  reason: string | null;
  ticketId: string | null;
  actorId: string;
  businessDayId: string | null;
  at: Date;
}

/** Inserts the rows in one statement. */
export async function insertMovements(tx: Tx, rows: readonly MovementRow[]): Promise<void> {
  if (rows.length === 0) return;
  await tx.stockMovement.createMany({ data: [...rows] });
}

/** An item's amount on hand before and after a move. */
export interface MovedItem {
  id: string;
  before: number;
  after: number;
}

/**
 * Moves each item's `onHand` by its delta in one
 * `UPDATE … FROM (VALUES …) RETURNING` (D20), answering the amounts before
 * and after. The items are already locked (`lockItems`). The one write of
 * `onHand` (D1).
 */
export async function moveOnHand(
  tx: Tx,
  deltas: readonly { id: string; delta: number }[],
): Promise<MovedItem[]> {
  if (deltas.length === 0) return [];
  const values = Prisma.join(
    deltas.map(({ id, delta }) => Prisma.sql`(${id}::uuid, ${delta}::int)`),
  );
  return tx.$queryRaw<MovedItem[]>`
    UPDATE "StockItem" AS item
    SET "onHand" = item."onHand" + moved.delta
    FROM (VALUES ${values}) AS moved(id, delta)
    WHERE item.id = moved.id
    RETURNING item.id, item."onHand" - moved.delta AS before, item."onHand" AS after`;
}
