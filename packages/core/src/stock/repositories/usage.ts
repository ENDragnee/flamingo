import type { Tx } from "@waldo/db";
import type { UseComponent } from "../domain/amounts";

/**
 * The recipes of a ticket's serves (EPIC-09/D2, D3): every component of
 * `serveIds`, with its stock item's loss, in one query by `serveId` over
 * `ServeComponent`. A serve's recipe is read as it is now, retired or not,
 * since the ticket was made from it (D9: forward only). A serve with no
 * recipe has no rows, so it uses nothing.
 */
export async function recipesOf(tx: Tx, serveIds: readonly string[]): Promise<UseComponent[]> {
  const ids = [...new Set(serveIds)];
  if (ids.length === 0) return [];
  const rows = await tx.serveComponent.findMany({
    where: { serveId: { in: ids } },
    select: {
      serveId: true,
      stockItemId: true,
      quantity: true,
      stockItem: { select: { lossBp: true } },
    },
    orderBy: [{ serveId: "asc" }, { stockItemId: "asc" }],
  });
  return rows.map((row) => ({
    serveId: row.serveId,
    stockItemId: row.stockItemId,
    quantity: row.quantity,
    lossBp: row.stockItem.lossBp,
  }));
}
