import { conditionalUpdate, Prisma, type RecordChanged, type Tx } from "@waldo/db";
import type { Result } from "@waldo/shared";

/**
 * What `stock` asks of `menu` inside its own transaction (EPIC-09/D5, D9):
 * the automatic sold out and a recipe's serve. `menu` keeps every write of
 * `MenuItem` and `MenuServe`.
 */

/**
 * Locks the menu items `FOR UPDATE` in ascending `id`, after the stock
 * items (EPIC-09/D1's lock order), and answers their names and stored
 * reasons; an unknown id is left out.
 */
export async function lockMenuItems(
  tx: Tx,
  ids: readonly string[],
): Promise<{ id: string; name: string; soldOutReason: "manual" | "out_of_stock" | null }[]> {
  const sorted = [...new Set(ids)].sort();
  if (sorted.length === 0) return [];
  return tx.$queryRaw`
    SELECT id, name, "soldOutReason"::text AS "soldOutReason" FROM "MenuItem"
    WHERE id IN (${Prisma.join(sorted.map((id) => Prisma.sql`${id}::uuid`))})
    ORDER BY id
    FOR UPDATE`;
}

/**
 * Sets `out_of_stock` while the item has no reason, or clears it while it
 * is `out_of_stock`; `RECORD_CHANGED` otherwise, so a `manual` reason is
 * never touched (EPIC-09/D5).
 */
export function setStockReason(
  tx: Tx,
  id: string,
  soldOut: boolean,
): Promise<Result<unknown, RecordChanged>> {
  return conditionalUpdate(tx.menuItem, {
    where: soldOut ? { id, soldOutReason: null } : { id, soldOutReason: "out_of_stock" },
    data: { soldOutReason: soldOut ? "out_of_stock" : null },
  });
}

/** A serve as a recipe save reads it, locked (EPIC-09/D9). */
export interface RecipeServeRow {
  id: string;
  name: string;
  retiredAt: Date | null;
  version: number;
  item: { id: string; name: string; station: "bar" | "kitchen" };
}

/**
 * Locks the serve's menu item and then the serve `FOR UPDATE`, the order
 * `retireServe` and `addServe` take (item, then serve), and answers the
 * serve with its item, or `null`. A serve never moves to another item, so
 * its item is read first without a lock.
 */
export async function lockServe(tx: Tx, serveId: string): Promise<RecipeServeRow | null> {
  const owner = await tx.menuServe.findUnique({ where: { id: serveId }, select: { itemId: true } });
  if (!owner) return null;
  await tx.$queryRaw`SELECT id FROM "MenuItem" WHERE id = ${owner.itemId}::uuid FOR UPDATE`;
  const [row] = await tx.$queryRaw<
    {
      id: string;
      name: string;
      retiredAt: Date | null;
      version: number;
      itemId: string;
      itemName: string;
      station: "bar" | "kitchen";
    }[]
  >`
    SELECT serve.id, serve.name, serve."retiredAt", serve.version,
           item.id AS "itemId", item.name AS "itemName", item.station::text AS station
    FROM "MenuServe" AS serve
    JOIN "MenuItem" AS item ON item.id = serve."itemId"
    WHERE serve.id = ${serveId}::uuid
    FOR UPDATE OF serve`;
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    retiredAt: row.retiredAt,
    version: row.version,
    item: { id: row.itemId, name: row.itemName, station: row.station },
  };
}

/** Bumps the serve's version while it still has `version` (DEC-0020). */
export function bumpServeRow(
  tx: Tx,
  serveId: string,
  version: number,
): Promise<Result<unknown, RecordChanged>> {
  return conditionalUpdate(tx.menuServe, {
    where: { id: serveId, version },
    data: { version: { increment: 1 } },
  });
}
