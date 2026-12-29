import { fillStockMessage, type StockUnit } from "@waldo/contracts";

/** An amount as people read it: "29,640 ml", "250 g", "2 pieces". */
export function formatAmount(amount: number, unit: StockUnit): string {
  const number = amount.toLocaleString("en-US");
  if (unit === "piece") return `${number} ${Math.abs(amount) === 1 ? "piece" : "pieces"}`;
  return `${number} ${unit}`;
}

/** The low-stock notification's title (EPIC-09/D8, D17): "Low stock: Habesha draft, 29,640 ml left". */
export function lowStockTitle(name: string, onHand: number, unit: StockUnit): string {
  return fillStockMessage("lowStockTitle", { name, left: formatAmount(onHand, unit) });
}

/** Where the notification opens: the stock screen with the item's sheet. */
export function stockItemHref(id: string): string {
  return `/stock?item=${id}`;
}

/** "Stock ran out: Campari" or "Stock is back: Campari, Gin" (EPIC-09/D18). */
export function soldOutReason(soldOut: boolean, names: readonly string[]): string {
  return fillStockMessage(soldOut ? "stockRanOut" : "stockIsBack", { names: names.join(", ") });
}
