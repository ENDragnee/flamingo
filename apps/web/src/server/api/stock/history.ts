import type { StockHistoryDeps } from "@waldo/api";

/**
 * The item's history (FEATURE-0906; EPIC-09/D14), wired from
 * `@waldo/core/stock`. `undefined` until the lane replaces it: its route
 * answers `unavailable`.
 */
export const history: StockHistoryDeps | undefined = undefined;
