/** An item is low while it is at or below its level (EPIC-09/D8). */
export function isLow(onHand: number, lowAt: number): boolean {
  return onHand <= lowAt;
}

/** "Count needed" while below zero (EPIC-09/D7). */
export function countNeeded(onHand: number): boolean {
  return onHand < 0;
}

/**
 * Whether a movement crossed the item's low level (EPIC-09/D8): `down` from
 * above it to at or below it, which notifies; `up` from at or below it to
 * above it, which dismisses the old alert; else `null`, so a further drop
 * while already low sends nothing.
 */
export function lowStockCrossing(
  before: number,
  after: number,
  lowAt: number,
): "down" | "up" | null {
  const wasLow = isLow(before, lowAt);
  const nowLow = isLow(after, lowAt);
  if (!wasLow && nowLow) return "down";
  if (wasLow && !nowLow) return "up";
  return null;
}
