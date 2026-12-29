import type { StockItemDeps } from "@waldo/api";

/**
 * Stock items (FEATURE-0902; EPIC-09/D12, D14), wired from
 * `@waldo/core/stock`. `undefined` until the lane replaces it: its routes
 * answer `unavailable`.
 */
export const items: StockItemDeps | undefined = undefined;
