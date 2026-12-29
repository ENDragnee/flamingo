import type { Tx } from "@waldo/db";
import { dayUse, screenDay } from "./day";
import { recipeCounts, STOCK_ITEM_SELECT, type StockItemRow } from "./shared";

/**
 * What deliveries, waste and counts write and read beyond the ledger
 * (FEATURE-0905; EPIC-09/D13). `onHand` moves only through
 * `applyMovements`; these never touch it.
 */

/**
 * A count was made (D13): sets `countedAt` and bumps `version`, as
 * `applyMovements` does not. The caller holds the item's lock. Answers the
 * row after.
 */
export function markCounted(tx: Tx, id: string, at: Date): Promise<StockItemRow> {
  return tx.stockItem.update({
    where: { id },
    data: { countedAt: at, version: { increment: 1 } },
    select: STOCK_ITEM_SELECT,
  });
}

/** The row as it stands, in the caller's transaction (after the movement). */
export function readMovedItem(tx: Tx, id: string): Promise<StockItemRow> {
  return tx.stockItem.findUniqueOrThrow({ where: { id }, select: STOCK_ITEM_SELECT });
}

/**
 * The item view's facts (D11, D14): used and wasted on the screen's day,
 * and how many live serves' recipes use it.
 */
export async function itemFacts(
  tx: Tx,
  id: string,
): Promise<{ usedToday: number; wasteToday: number; recipeCount: number }> {
  const day = await screenDay(tx);
  const use = day ? (await dayUse(tx, day.id, [id])).get(id) : undefined;
  const recipes = await recipeCounts(tx, [id]);
  return {
    usedToday: use?.usedToday ?? 0,
    wasteToday: use?.wasteToday ?? 0,
    recipeCount: recipes.get(id) ?? 0,
  };
}
