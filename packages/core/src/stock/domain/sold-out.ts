/**
 * The automatic sold out (EPIC-09/D5). Pure: the caller reads the item's
 * live serves and works out each one's servings left (`servingsLeft`).
 */

/** What the stock says of one menu item: `out_of_stock`, or nothing. */
export type StockVerdict = "out_of_stock" | null;

/**
 * `out_of_stock` when tracking is on, the item has a live serve, every live
 * serve is tracked and every one has none left; else nothing. An item with
 * any untracked serve is never sold out for stock (spec "Item with an
 * untracked serve").
 */
export function soldOutVerdict(tracking: boolean, left: readonly (number | null)[]): StockVerdict {
  if (!tracking || left.length === 0) return null;
  return left.every((value) => value === 0) ? "out_of_stock" : null;
}

/**
 * What must change for an item whose stored reason is `stored`: sold out,
 * available, or nothing. A `manual` reason is never touched (staff win).
 */
export function soldOutChange(
  stored: "manual" | "out_of_stock" | null,
  verdict: StockVerdict,
): boolean | null {
  if (stored === "manual") return null;
  if (stored === null && verdict === "out_of_stock") return true;
  if (stored === "out_of_stock" && verdict === null) return false;
  return null;
}
