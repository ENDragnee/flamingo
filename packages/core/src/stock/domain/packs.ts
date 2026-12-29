import type { StockPacks } from "@waldo/contracts";

/**
 * `onHand` as whole packs and the rest (EPIC-09/D6): 4,160 ml of a 750 ml
 * bottle is 5 bottles and 410 ml. `null` for an item with no pack size, and
 * below zero, where only the base units are shown.
 */
export function packsOf(onHand: number, packSize: number | null): StockPacks {
  if (packSize === null || packSize <= 0 || onHand < 0) return null;
  return { whole: Math.floor(onHand / packSize), rest: onHand % packSize };
}
