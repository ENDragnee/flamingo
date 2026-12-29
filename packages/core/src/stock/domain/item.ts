import { fillStockMessage, lossPercentOf, type StockUnit } from "@waldo/contracts";

type Station = "bar" | "kitchen";

/** The fields of a stock item an edit may change (EPIC-09/D12). */
export interface StockItemFields {
  name: string;
  station: Station;
  category: string | null;
  unit: StockUnit;
  packSize: number | null;
  packLabel: string | null;
  lowAt: number;
  lossBp: number;
}

/**
 * Whether an edit changes the station or the unit (EPIC-09/D12), which is
 * refused with `in_use` once the item has a movement or a recipe.
 */
export function changesStationOrUnit(
  before: Pick<StockItemFields, "station" | "unit">,
  change: Partial<Pick<StockItemFields, "station" | "unit">>,
): boolean {
  return (
    (change.station !== undefined && change.station !== before.station) ||
    (change.unit !== undefined && change.unit !== before.unit)
  );
}

/**
 * The fields an edit really changes, before and after, for its audit entry
 * (EPIC-09/D18): a loss change shows `lossBp` both ways (spec "Loss change
 * audited"). Empty when nothing changes.
 */
export function changedFields(
  before: StockItemFields,
  change: Partial<StockItemFields>,
): { before: Partial<StockItemFields>; after: Partial<StockItemFields> } {
  const was: Record<string, unknown> = {};
  const now: Record<string, unknown> = {};
  for (const key of Object.keys(change) as (keyof StockItemFields)[]) {
    const value = change[key];
    if (value === undefined || value === before[key]) continue;
    was[key] = before[key];
    now[key] = value;
  }
  return { before: was as Partial<StockItemFields>, after: now as Partial<StockItemFields> };
}

/** "There is already a stock item named Injera", with "… It is archived: restore it instead". */
export function nameTakenMessage(name: string, archived: boolean): string {
  return fillStockMessage(archived ? "nameTakenArchived" : "nameTaken", { name });
}

/** "Remove it from these recipes first: Negroni, Gin and tonic (Double)". */
export function inRecipesMessage(
  serves: readonly { itemName: string; serveName: string }[],
): string {
  const names = serves.map(({ itemName, serveName }) =>
    serveName === "Regular" ? itemName : `${itemName} (${serveName})`,
  );
  return fillStockMessage("inRecipes", { serves: [...new Set(names)].join(", ") });
}

/** The loss as the form shows it: 1200 basis points is 12. */
export const lossPercent = lossPercentOf;
