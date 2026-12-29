import { fillStockMessage, STOCK_MESSAGES, type FieldError } from "@waldo/contracts";

type Station = "bar" | "kitchen";

/** A stock item a recipe names, as the recipe rules read it. */
export interface RecipeStockItem {
  id: string;
  name: string;
  station: Station;
  archivedAt: Date | null;
}

/**
 * The recipe rules of EPIC-09/D9 for a serve of a `station` item, each on
 * `components.{n}.stockItemId`: the stock item must exist, be live and be of
 * the item's station (spec "Station mismatch", "Archived stock item in a
 * recipe"), and a stock item may appear once (the second is refused). The
 * amounts and the count are the schema's. Empty when the recipe may be saved.
 */
export function recipeErrors(
  station: Station,
  components: readonly { stockItemId: string }[],
  found: ReadonlyMap<string, RecipeStockItem>,
): FieldError[] {
  const errors: FieldError[] = [];
  const seen = new Set<string>();
  components.forEach(({ stockItemId }, n) => {
    const field = `components.${n}.stockItemId`;
    const item = found.get(stockItemId);
    let message: string | null = null;
    if (!item) message = STOCK_MESSAGES.componentItem;
    else if (seen.has(stockItemId))
      message = fillStockMessage("componentTwice", { name: item.name });
    else if (item.archivedAt !== null) {
      message = fillStockMessage("componentArchived", { name: item.name });
    } else if (item.station !== station) {
      message = fillStockMessage(
        item.station === "bar" ? "componentBarStock" : "componentKitchenStock",
        { name: item.name },
      );
    }
    seen.add(stockItemId);
    if (message) errors.push({ field, messages: [message] });
  });
  return errors;
}
