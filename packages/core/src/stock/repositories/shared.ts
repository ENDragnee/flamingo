import { Prisma, type Db, type Tx } from "@waldo/db";

type Station = "bar" | "kitchen";

/** What every stock read and write takes of a stock item (EPIC-09/D14). */
export const STOCK_ITEM_SELECT = {
  id: true,
  name: true,
  station: true,
  category: true,
  unit: true,
  packSize: true,
  packLabel: true,
  onHand: true,
  lowAt: true,
  lossBp: true,
  countedAt: true,
  archivedAt: true,
  version: true,
} as const satisfies Prisma.StockItemSelect;
export type StockItemRow = Prisma.StockItemGetPayload<{ select: typeof STOCK_ITEM_SELECT }>;

/** The stock item, or `null`. */
export function findStockItem(db: Db | Tx, id: string): Promise<StockItemRow | null> {
  return db.stockItem.findUnique({ where: { id }, select: STOCK_ITEM_SELECT });
}

/**
 * Locks the stock items `FOR UPDATE` in ascending `id` (EPIC-09/D1's lock
 * order: after the ticket, before the menu items), so two writers touching
 * the same items queue and never deadlock. Answers the rows found, in `id`
 * order; an unknown id is left out.
 */
export async function lockItems(tx: Tx, ids: readonly string[]): Promise<StockItemRow[]> {
  const sorted = [...new Set(ids)].sort();
  if (sorted.length === 0) return [];
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "StockItem"
    WHERE id IN (${Prisma.join(sorted.map((id) => Prisma.sql`${id}::uuid`))})
    ORDER BY id
    FOR UPDATE`;
  if (locked.length === 0) return [];
  return tx.stockItem.findMany({
    where: { id: { in: locked.map((row) => row.id) } },
    select: STOCK_ITEM_SELECT,
    orderBy: { id: "asc" },
  });
}

/**
 * The active accounts that hold `permission` in `scope` (EPIC-09/D8): admin
 * through `*` (no rows stored), other roles through a grant of that scope
 * or of none. The low-stock notification goes to them.
 */
export function holdersOf(
  db: Db | Tx,
  permission: string,
  scope: Station,
): Promise<{ id: string }[]> {
  return db.user.findMany({
    where: {
      banned: false,
      OR: [
        { role: "admin" },
        {
          roleRecord: {
            permissions: { some: { permission, OR: [{ scope }, { scope: null }] } },
          },
        },
      ],
    },
    select: { id: true },
    orderBy: { id: "asc" },
  });
}

/** How many live serves' recipes use each item (D14's `recipeCount`). */
export async function recipeCounts(
  db: Db | Tx,
  stockItemIds: readonly string[],
): Promise<Map<string, number>> {
  if (stockItemIds.length === 0) return new Map();
  const rows = await db.serveComponent.groupBy({
    by: ["stockItemId"],
    where: { stockItemId: { in: [...stockItemIds] }, serve: { retiredAt: null } },
    _count: { _all: true },
  });
  return new Map(rows.map((row) => [row.stockItemId, row._count._all]));
}
