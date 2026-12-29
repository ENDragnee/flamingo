import type { StockMovementDeps } from "@waldo/api";

/**
 * Deliveries, waste and counts (FEATURE-0905; EPIC-09/D13), wired from
 * `@waldo/core/stock` with `stockTracking: () => venueFlag("stock")`.
 * `undefined` until the lane replaces it: its routes answer `unavailable`.
 */
export const movements: StockMovementDeps | undefined = undefined;
