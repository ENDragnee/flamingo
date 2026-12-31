import type { RecipeComponent, SetRecipe, StockItem, StockUnit } from "@waldo/api-client";
import { MAX_RECIPE_QUANTITY, STOCK_MESSAGES } from "@waldo/contracts";
import type { Problems } from "./item-form";

/** One stock item of a recipe as the form holds it. */
export interface ComponentDraft {
  /** Tells rows apart; the stock item's id once it is saved. */
  key: string;
  /** Empty until one is chosen. */
  stockItemId: string;
  name: string;
  unit: StockUnit | null;
  archived: boolean;
  /** As typed, in base units. */
  quantity: string;
}

/** A row with no stock item chosen yet. */
export const emptyComponent = (key: string): ComponentDraft => ({
  key,
  stockItemId: "",
  name: "",
  unit: null,
  archived: false,
  quantity: "",
});

export const componentDrafts = (components: readonly RecipeComponent[]): ComponentDraft[] =>
  components.map(({ quantity, ...component }) => ({
    ...component,
    key: component.stockItemId,
    quantity: String(quantity),
  }));

/** The row once `item` is chosen in it. An amount in another unit would mean something else. */
export function withStockItem(draft: ComponentDraft, item: StockItem | undefined): ComponentDraft {
  if (!item) return { ...emptyComponent(draft.key), quantity: draft.quantity };
  return {
    ...draft,
    stockItemId: item.id,
    name: item.name,
    unit: item.unit,
    archived: item.archivedAt !== null,
    quantity: draft.unit === null || draft.unit === item.unit ? draft.quantity : "",
  };
}

/** A whole number of base units as typed ("1,500"), or `null`. */
function parseQuantity(typed: string): number | null {
  const text = typed.replaceAll(/[\s,]/g, "");
  if (!/^\d{1,9}$/.test(text)) return null;
  const quantity = Number(text);
  return quantity >= 1 && quantity <= MAX_RECIPE_QUANTITY ? quantity : null;
}

/**
 * The components to send, or what to fix first, named as the API names them:
 * `components.0.quantity`. What depends on the stock item itself (archived,
 * of the other station, chosen twice) is the API's to refuse (EPIC-09/D9).
 */
export function readRecipe(
  drafts: readonly ComponentDraft[],
): { components: SetRecipe["components"] } | { problems: Problems } {
  const problems: Record<string, string> = {};
  const components = drafts.map(({ stockItemId, quantity: typed }, index) => {
    const quantity = parseQuantity(typed);
    if (!stockItemId) problems[`components.${index}.stockItemId`] = STOCK_MESSAGES.componentItem;
    if (quantity === null) {
      problems[`components.${index}.quantity`] = STOCK_MESSAGES.componentQuantity;
    }
    return { stockItemId, quantity: quantity ?? 0 };
  });
  return Object.keys(problems).length > 0 ? { problems } : { components };
}

/** Whether the drafts say something other than the saved recipe, whatever their order. */
export function recipeChanged(
  drafts: readonly ComponentDraft[],
  saved: readonly RecipeComponent[],
): boolean {
  const key = (rows: readonly ComponentDraft[]) =>
    rows
      .map(({ stockItemId, quantity }) => `${stockItemId}:${parseQuantity(quantity) ?? quantity}`)
      .sort()
      .join();
  return key(drafts) !== key(componentDrafts(saved));
}

/**
 * What a row's list offers: the station's stock items by name, and first the
 * one the row has when that is no longer among them (archived, or moved to
 * the other station).
 */
export function stockChoices(
  draft: ComponentDraft,
  items: readonly StockItem[],
): { id: string; label: string }[] {
  const choices = items
    .map(({ id, name }) => ({ id, label: name }))
    .sort((a, b) => a.label.localeCompare(b.label));
  if (!draft.stockItemId || items.some(({ id }) => id === draft.stockItemId)) return choices;
  const label = draft.archived ? `${draft.name} (archived)` : draft.name;
  return [{ id: draft.stockItemId, label }, ...choices];
}

/** The amount's label, with the stock item's unit once it is known. */
export function amountLabel(unit: StockUnit | null): string {
  if (!unit) return "Amount";
  return `Amount (${unit === "piece" ? "pieces" : unit})`;
}

/** Servings left as the API counts them, or `null` for a serve that is not tracked. */
export function servingsLeftText(left: number | null): string | null {
  if (left === null) return null;
  return left === 1 ? "1 serving left" : `${left.toLocaleString("en")} servings left`;
}
