import type { StockAmount } from "@waldo/contracts";

/**
 * An amount in base units (EPIC-09/D13): units as they are, packs times the
 * item's pack size; `null` for packs on an item with no pack size, which
 * the use case refuses on `in`.
 */
export function toUnits(amount: StockAmount, packSize: number | null): number | null {
  if (amount.in === "units") return amount.quantity;
  if (packSize === null) return null;
  return amount.quantity * packSize;
}
