import {
  ApiError,
  type Station,
  type StockItem,
  type StockItemList,
  type StockUnit,
} from "@waldo/api-client";
import { fillStockMessage } from "@waldo/contracts";
import { readRefusalOf } from "@/shared/read-refusal";
import { venueClock, type VenueClock } from "@/shared/venue-clock";

/** The day is the venue's date, "YYYY-MM-DD", so it is read as it stands. */
const { date: dateText } = venueClock("UTC");

export const STATIONS = [
  { value: "bar", label: "Bar" },
  { value: "kitchen", label: "Kitchen" },
] as const satisfies readonly { value: Station; label: string }[];

// ── What someone may do ──────────────────────────────────────────────────

/** From the person's permissions, never their role (EPIC-09/D10). */
export interface StockRights {
  wasteStations: readonly Station[];
  receives: boolean;
  counts: boolean;
  /** Add, edit, archive and restore items. */
  manages: boolean;
}

export type StockAction = "waste" | "receive" | "count";

/** What the card offers the person, in its order; editing is in the item's sheet. */
export function actionsOf(
  { station }: Pick<StockItem, "station">,
  may: StockRights,
): StockAction[] {
  return [
    ...(may.wasteStations.includes(station) ? (["waste"] as const) : []),
    ...(may.receives ? (["receive"] as const) : []),
    ...(may.counts ? (["count"] as const) : []),
  ];
}

// ── What a card says ─────────────────────────────────────────────────────

/** "4,160 ml", "1 piece", "24 pieces", as the low-stock notification says it. */
export function amountText(amount: number, unit: StockUnit): string {
  const number = amount.toLocaleString("en-US");
  if (unit === "piece") return `${number} ${Math.abs(amount) === 1 ? "piece" : "pieces"}`;
  return `${number} ${unit}`;
}

/** "+24 pieces" or "-40 ml", for what a movement changed. */
export const signedText = (change: number, unit: StockUnit): string =>
  `${change > 0 ? "+" : ""}${amountText(change, unit)}`;

/** "bottles", "boxes", "cakes of 12". A label that ends in a size stays as admin typed it. */
export function packsWord(label: string): string {
  const of = label.indexOf(" of ");
  const [name, rest] = of > 0 ? [label.slice(0, of), label.slice(of)] : [label, ""];
  if (!/[a-z]$/i.test(name) || /\d\s*[a-z]{1,2}$/i.test(name)) return label;
  if (/(ss|x|z|ch|sh)$/i.test(name)) return `${name}es${rest}`;
  if (/s$/i.test(name)) return label;
  if (/[^aeiou]y$/i.test(name)) return `${name.slice(0, -1)}ies${rest}`;
  return `${name}s${rest}`;
}

/**
 * "5 bottles + 410 ml" (EPIC-09/D6), or `null` where the base units say it
 * all: no pack size, below zero, or less than one pack.
 */
export function packsText({
  packs,
  packLabel,
  unit,
}: Pick<StockItem, "packs" | "packLabel" | "unit">): string | null {
  if (!packs || !packLabel || packs.whole === 0) return null;
  const whole = `${packs.whole.toLocaleString("en-US")} ${packs.whole === 1 ? packLabel : packsWord(packLabel)}`;
  return packs.rest === 0 ? whole : `${whole} + ${amountText(packs.rest, unit)}`;
}

/** Below zero the amount is wrong rather than low, so it says only that (EPIC-09/D7). */
export function markOf({ low, countNeeded }: Pick<StockItem, "low" | "countNeeded">) {
  if (countNeeded) return { label: "Count needed", tone: "trouble" } as const;
  return low ? ({ label: "Low", tone: "waiting" } as const) : null;
}

/** An archived item is only that: nobody acts on its amount. */
export const cardMark = (item: Pick<StockItem, "low" | "countNeeded" | "archivedAt">) =>
  item.archivedAt ? ({ label: "Archived", tone: "neutral" } as const) : markOf(item);

/** "12% line loss", or `null` for an item with none. */
export const lossText = (percent: number): string | null =>
  percent > 0 ? `${percent}% line loss` : null;

/** "today", or "on Wed 30 Dec" once that day is closed (EPIC-09/D11). */
export const dayWhen = ({ open, businessDate }: NonNullable<StockItemList["day"]>): string =>
  open ? "today" : `on ${dateText(businessDate)}`;

/**
 * "used 480 ml today · waste 40 ml"; with a closed day its date in place of
 * "today", and `null` before the first day (EPIC-09/D11).
 */
export function usageText(
  { usedToday, wasteToday, unit }: Pick<StockItem, "usedToday" | "wasteToday" | "unit">,
  day: StockItemList["day"],
): string | null {
  if (!day) return null;
  return `used ${amountText(usedToday, unit)} ${dayWhen(day)} · waste ${amountText(wasteToday, unit)}`;
}

/** "Never counted", or when it last was: "Counted Wed 30 Dec, 12:00". */
export const countedText = (countedAt: string | null, clock: VenueClock): string =>
  countedAt ? `Counted ${clock.date(countedAt)}, ${clock.time(countedAt)}` : "Never counted";

/** The day the cards' used and waste are of, said once above them. */
export function dayText(day: StockItemList["day"]): string {
  if (!day) return "Used and waste show here once a business day has been opened.";
  const date = dateText(day.businessDate);
  return `Used and waste: ${day.open ? `${date}, day open` : fillStockMessage("dayClosed", { date })}`;
}

// ── Finding an item ──────────────────────────────────────────────────────

export type StockFilter = "all" | "low" | "count" | `category:${string}`;

interface FilterChip {
  value: StockFilter;
  label: string;
  count: number;
}

const matches = (item: StockItem, filter: StockFilter): boolean => {
  if (filter === "all") return true;
  if (filter === "low") return item.low;
  if (filter === "count") return item.countNeeded;
  return `category:${item.category}` === filter;
};

/** The categories in use, by name. */
export const categoriesOf = (items: readonly StockItem[]): string[] =>
  [...new Set(items.flatMap(({ category }) => category ?? []))].sort((a, b) => a.localeCompare(b));

/** All, Low, Count needed, then the categories by name, each with how many items it has. */
export function stockFilters(items: readonly StockItem[]): FilterChip[] {
  const chips: Omit<FilterChip, "count">[] = [
    { value: "all", label: "All" },
    { value: "low", label: "Low" },
    { value: "count", label: "Count needed" },
    ...categoriesOf(items).map((name) => ({ value: `category:${name}` as const, label: name })),
  ];
  return chips.map((chip) => ({
    ...chip,
    count: items.filter((item) => matches(item, chip.value)).length,
  }));
}

/** The items the filter and the search leave, in the API's order: low ones first (EPIC-09/D14). */
export function findStock(
  items: readonly StockItem[],
  { filter, search }: { filter: StockFilter; search: string },
): StockItem[] {
  const wanted = search.trim().toLowerCase();
  return items.filter((item) => matches(item, filter) && item.name.toLowerCase().includes(wanted));
}

/** Why no item is listed. */
export function emptyText(hasItems: boolean, filter: StockFilter, search: string): string {
  if (!hasItems) return "There are no stock items here yet.";
  if (search.trim()) return "Nothing matches that search.";
  return filter === "count" ? "Nothing needs a count." : "Nothing is low.";
}

/**
 * A list with one item as a write answered it, until it is read again. Live
 * and archived items are two lists, so the item may join this one or leave it.
 */
export function withItem(list: StockItemList, item: StockItem, archived: boolean): StockItemList {
  const has = list.items.some(({ id }) => id === item.id);
  const items =
    (item.archivedAt !== null) !== archived
      ? list.items.filter(({ id }) => id !== item.id)
      : has
        ? list.items.map((one) => (one.id === item.id ? item : one))
        : [...list.items, item];
  return {
    ...list,
    items,
    neverCounted: items.filter(({ countedAt }) => countedAt === null).length,
  };
}

// ── Refusals ─────────────────────────────────────────────────────────────

/** Their permission or the `stock` module is gone; the API does not say which. */
export const isRefused = (error: unknown): boolean =>
  error instanceof ApiError && error.status === 403;

/** Why the list did not come. */
export const stockRefusalOf = (error: unknown): string =>
  isRefused(error)
    ? "You can't see the stock. It is switched off for you, or your role doesn't include it. Ask admin."
    : readRefusalOf(error, "Couldn't load the stock. Reload the page to try again.", []).message;
