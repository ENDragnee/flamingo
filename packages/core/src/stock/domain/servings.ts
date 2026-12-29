import { perServing } from "./amounts";

/** One component of a serve as servings left reads it: its amount, and its item's stock. */
export interface ServingComponent {
  stockItemId: string;
  quantity: number;
  lossBp: number;
  onHand: number;
}

/**
 * Servings left of a serve (EPIC-09/D4): the fewest whole servings any of
 * its components allows, below zero counting as none; `null` for a serve
 * with no components, which is not tracked. 200 ml of whisky is 5 singles
 * of 40 ml and 2 doubles of 80 ml.
 */
export function servingsLeft(components: readonly ServingComponent[]): number | null {
  if (components.length === 0) return null;
  return Math.min(
    ...components.map(({ quantity, lossBp, onHand }) =>
      Math.floor(Math.max(onHand, 0) / perServing(quantity, lossBp)),
    ),
  );
}
