import type { StockServingsDeps } from "@waldo/api";

/**
 * Servings left (FEATURE-0904; EPIC-09/D4), wired from `@waldo/core/stock`
 * with `stockTracking: () => venueFlag("stock")`. `undefined` until the
 * lane replaces it: its route answers `unavailable`.
 */
export const servings: StockServingsDeps | undefined = undefined;
