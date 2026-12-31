import type { CreateStockItem, StockItem, StockUnit, UpdateStockItem } from "@waldo/api-client";
import {
  fillStockMessage,
  MAX_LOSS_PERCENT,
  MAX_LOW_AT,
  MAX_PACK_SIZE,
  STOCK_MESSAGES,
} from "@waldo/contracts";
import { unitWord, wholeNumber, type Problems } from "./movements";

/** A stock item as typed (EPIC-09/D12). */
export interface ItemDraft {
  name: string;
  station: StockItem["station"];
  category: string;
  /** `null` until one is chosen: it can't change once the item is in use. */
  unit: StockUnit | null;
  packSize: string;
  packLabel: string;
  lowAt: string;
  lossPercent: string;
}

export const newItemDraft = (station: StockItem["station"]): ItemDraft => ({
  name: "",
  station,
  category: "",
  unit: null,
  packSize: "",
  packLabel: "",
  lowAt: "",
  lossPercent: "",
});

export const itemDraft = (item: StockItem): ItemDraft => ({
  name: item.name,
  station: item.station,
  category: item.category ?? "",
  unit: item.unit,
  packSize: item.packSize === null ? "" : String(item.packSize),
  packLabel: item.packLabel ?? "",
  lowAt: String(item.lowAt),
  lossPercent: String(item.lossPercent),
});

/** A percentage with at most two decimals, or `null`. */
function percentOf(typed: string): number | null {
  const text = typed.trim();
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(text)) return null;
  return Number(text) <= MAX_LOSS_PERCENT ? Number(text) : null;
}

type ItemDetails = Required<CreateStockItem>;

/** The item to save, or what to fix first. An empty low level or loss is 0. */
export function readItem(
  draft: ItemDraft,
): { details: ItemDetails; problems?: never } | { details?: never; problems: Problems } {
  const { station, unit } = draft;
  const name = draft.name.trim();
  const packLabel = draft.packLabel.trim() || null;
  const sizeTyped = draft.packSize.trim() !== "";
  const packSize = wholeNumber(draft.packSize);
  const sizeFits = packSize !== null && packSize >= 1 && packSize <= MAX_PACK_SIZE;
  const lowAt = draft.lowAt.trim() ? wholeNumber(draft.lowAt) : 0;
  const lossPercent = draft.lossPercent.trim() ? percentOf(draft.lossPercent) : 0;
  const inUnit = { unit: unit ? unitWord(unit) : "units" };

  const problems: Problems = {
    ...(!name && { name: STOCK_MESSAGES.nameMissing }),
    ...(!unit && { unit: STOCK_MESSAGES.unit }),
    ...(sizeTyped && !sizeFits
      ? { packSize: fillStockMessage("packSize", inUnit) }
      : sizeTyped !== (packLabel !== null) && {
          [sizeTyped ? "packLabel" : "packSize"]: STOCK_MESSAGES.packTogether,
        }),
    ...((lowAt === null || lowAt > MAX_LOW_AT) && { lowAt: fillStockMessage("lowAt", inUnit) }),
    ...(lossPercent === null && { lossPercent: STOCK_MESSAGES.lossPercent }),
  };
  if (!unit || lowAt === null || lossPercent === null || Object.keys(problems).length > 0) {
    return { problems };
  }
  return {
    details: {
      name,
      station,
      category: draft.category.trim() || null,
      unit,
      packSize,
      packLabel,
      lowAt,
      lossPercent,
    },
  };
}

/** Whether the form says anything other than what is saved. */
export const isItemChanged = (draft: ItemDraft, saved: StockItem): boolean =>
  JSON.stringify(readItem(draft)) !== JSON.stringify(readItem(itemDraft(saved)));

/** Only the fields that differ from `saved`, with its version; a pack's size and name go together. */
export function itemChanges(details: ItemDetails, saved: StockItem): UpdateStockItem {
  const { packSize, packLabel, ...rest } = details;
  const changed = Object.fromEntries(
    Object.entries(rest).filter(([field, value]) => value !== saved[field as keyof typeof rest]),
  );
  const packChanged = packSize !== saved.packSize || packLabel !== saved.packLabel;
  return { version: saved.version, ...changed, ...(packChanged && { packSize, packLabel }) };
}

const FIELD_NAMES: Record<keyof ItemDraft, string> = {
  name: "name",
  station: "station",
  category: "category",
  unit: "unit",
  packSize: "pack size",
  packLabel: "pack name",
  lowAt: "low-stock level",
  lossPercent: "loss",
};

/**
 * What someone else saved in the very fields typed here, which saving again
 * would replace: "It now has low-stock level 1000." `null` when there are none.
 */
export function savedMeanwhileText(
  typed: Partial<ItemDraft>,
  before: StockItem,
  now: StockItem,
): string | null {
  const [was, is] = [itemDraft(before), itemDraft(now)];
  const both = (Object.keys(typed) as (keyof ItemDraft)[]).filter(
    (field) => was[field] !== is[field],
  );
  if (both.length === 0) return null;
  return `It now has ${both.map((field) => `${FIELD_NAMES[field]} ${is[field] || "empty"}`).join(", ")}.`;
}
