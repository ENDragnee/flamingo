import {
  ApiError,
  type Station,
  type StockItem,
  type StockItemList,
  type StockMovementKind,
} from "@waldo/api-client";
import { readRefusalOf } from "@/shared/read-refusal";
import type { VenueClock } from "@/shared/venue-clock";
import { amountText, dayWhen, isRefused, STATIONS, stockRefusalOf } from "./stock";

// ── The item's facts ─────────────────────────────────────────────────────

/** "Bar · Spirits", under the item's name. */
export function placeText({ station, category }: Pick<StockItem, "station" | "category">): string {
  const { label } = STATIONS.find(({ value }) => value === station)!;
  return category ? `${label} · ${category}` : label;
}

/** What the sheet lists of an item, under what is on hand. `day` is of the used and the waste. */
export function factsOf(
  item: StockItem,
  day: StockItemList["day"],
  clock: VenueClock,
): { label: string; value: string }[] {
  const { unit, packSize, packLabel, lossPercent, countedAt, recipeCount } = item;
  return [
    ...(packSize !== null && packLabel
      ? [{ label: "Pack", value: `1 ${packLabel} is ${amountText(packSize, unit)}` }]
      : []),
    { label: "Low at", value: amountText(item.lowAt, unit) },
    ...(lossPercent > 0 ? [{ label: "Line loss", value: `${lossPercent}%` }] : []),
    ...(day
      ? [
          { label: `Used ${dayWhen(day)}`, value: amountText(item.usedToday, unit) },
          { label: `Waste ${dayWhen(day)}`, value: amountText(item.wasteToday, unit) },
        ]
      : []),
    {
      label: "Last counted",
      value: countedAt ? `${clock.date(countedAt)}, ${clock.time(countedAt)}` : "Never",
    },
    {
      label: "In recipes",
      value:
        recipeCount === 0 ? "None" : `${recipeCount} ${recipeCount === 1 ? "serve" : "serves"}`,
    },
  ];
}

/**
 * Why the item can't be shown. `stations` are the ones the person sees;
 * `listRefused` is that they see no stock at all, which is not the item's doing.
 */
export function itemRefusalOf(
  error: unknown,
  { stations, listRefused }: { stations: readonly Station[]; listRefused: boolean },
): string {
  if (isRefused(error)) {
    const other = STATIONS.find(({ value }) => !stations.includes(value));
    return listRefused || !other
      ? stockRefusalOf(error)
      : `This item is in the ${other.value}'s stock, which your role doesn't include. Ask admin.`;
  }
  // An address that is no item's id is refused as `validation`.
  if (error instanceof ApiError && ["not_found", "validation"].includes(error.code)) {
    return "There is no such stock item. The link may be old or incomplete.";
  }
  return readRefusalOf(error, "Couldn't load this item. Try again.", []).message;
}

/** Asking again may help: the item itself was not refused. */
export const mayTryAgain = (error: unknown): boolean =>
  !(error instanceof ApiError) || error.status === 0 || error.status >= 500;

// ── Its history (EPIC-09/D14) ────────────────────────────────────────────

export type HistoryFilter = "all" | StockMovementKind;

export const KIND_LABEL: Record<StockMovementKind, string> = {
  receive: "Delivery",
  consume: "Used",
  waste: "Waste",
  count_adjust: "Count",
  reverse: "Put back",
};

/** No chip for "Put back": nothing records it yet (EPIC-09/D2), and "All" would show it. */
export const HISTORY_FILTERS = [
  { value: "all", label: "All" },
  { value: "receive", label: "Deliveries" },
  { value: "consume", label: "Used" },
  { value: "waste", label: "Waste" },
  { value: "count_adjust", label: "Counts" },
] as const satisfies readonly { value: HistoryFilter; label: string }[];

const NONE_YET: Record<HistoryFilter, string> = {
  all: "Nothing has gone in or out of this item yet.",
  receive: "No deliveries yet.",
  consume: "No ticket has used it yet.",
  waste: "No waste yet.",
  count_adjust: "No count has corrected it yet.",
  reverse: "Nothing was put back yet.",
};

/** Why the history has no rows. */
export const historyEmptyText = (filter: HistoryFilter): string => NONE_YET[filter];

/** Why the history, or its next page, did not come. */
export const historyRefusalOf = (error: unknown, otherwise: string): string =>
  isRefused(error) ? stockRefusalOf(error) : readRefusalOf(error, otherwise, []).message;
