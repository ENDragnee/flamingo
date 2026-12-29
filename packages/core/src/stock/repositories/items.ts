import { Prisma, versionedUpdate, type Db, type RecordChanged, type Tx } from "@waldo/db";
import type { Result } from "@waldo/shared";
import type { StockItemFields } from "../domain/item";
import { STOCK_ITEM_SELECT, type StockItemRow } from "./shared";

type Station = "bar" | "kitchen";

/**
 * Stock items (FEATURE-0902; EPIC-09/D12, D14): the list, the add, the
 * edit, archive and restore. The shared reads (`findStockItem`,
 * `lockItems`, `recipeCounts`) and the day's figures (`screenDay`,
 * `dayUse`) are the base's.
 */

/** The live (or the archived) items of `stations`, in no particular order: the use case sorts. */
export function stockItemRows(
  db: Db | Tx,
  scope: { stations: readonly Station[]; archived: boolean },
): Promise<StockItemRow[]> {
  return db.stockItem.findMany({
    where: {
      station: { in: [...scope.stations] },
      archivedAt: scope.archived ? { not: null } : null,
    },
    select: STOCK_ITEM_SELECT,
  });
}

/** A new item, with nothing on hand and no count (D12). */
export function insertStockItem(tx: Tx, fields: StockItemFields): Promise<StockItemRow> {
  return tx.stockItem.create({ data: fields, select: STOCK_ITEM_SELECT });
}

/**
 * Saves an edit, archive or restore while the item still has `version`, and
 * bumps the version (DEC-0020).
 */
export function updateStockItemRow(
  tx: Tx,
  id: string,
  version: number,
  data: Partial<StockItemFields> & { archivedAt?: Date | null },
): Promise<Result<unknown, RecordChanged>> {
  return versionedUpdate(tx.stockItem, { id, version, data });
}

/**
 * The item holding `name`, archived or not: the name is `citext`, so the
 * match ignores case as the unique index does (D12).
 */
export function stockItemNamed(
  db: Db | Tx,
  name: string,
): Promise<{ name: string; archivedAt: Date | null } | null> {
  return db.stockItem.findUnique({
    where: { name },
    select: { name: true, archivedAt: true },
  });
}

/**
 * Whether the item has a movement or is in a recipe, a retired serve's
 * included (D12): its station and unit are then fixed, since the amounts
 * already written are in that unit and that station's stock.
 */
export async function isInUse(db: Db | Tx, id: string): Promise<boolean> {
  const [movement, component] = await Promise.all([
    db.stockMovement.findFirst({
      where: { stockItemId: id },
      select: { id: true },
    }),
    db.serveComponent.findFirst({
      where: { stockItemId: id },
      select: { serveId: true },
    }),
  ]);
  return movement !== null || component !== null;
}

/**
 * The live serves whose recipe uses the item (D12's `in_recipes`), by menu
 * item name, then the serve's place. A retired serve's recipe does not
 * count.
 */
export async function liveRecipeServes(
  db: Db | Tx,
  id: string,
): Promise<{ itemName: string; serveName: string }[]> {
  const rows = await db.serveComponent.findMany({
    where: { stockItemId: id, serve: { retiredAt: null } },
    select: {
      serve: { select: { name: true, item: { select: { name: true } } } },
    },
    orderBy: [
      { serve: { item: { name: "asc" } } },
      { serve: { sortOrder: "asc" } },
      { serve: { name: "asc" } },
    ],
  });
  return rows.map(({ serve }) => ({
    itemName: serve.item.name,
    serveName: serve.name,
  }));
}

/**
 * Whether `error` is the unique violation of `StockItem_name_key` (D12's
 * `name_taken`). Prisma puts the constraint in `meta` in a shape that
 * differs between the query engine and driver adapters, so search all of
 * it. Any other database error stays a 500.
 */
export function isNameTaken(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") {
    return false;
  }
  const name = "StockItem_name_key";
  return JSON.stringify(error.meta ?? {}).includes(name) || error.message.includes(name);
}
