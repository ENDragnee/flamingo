import type { StockRecipeDeps } from "@waldo/api";

/**
 * Recipes per serve (FEATURE-0903; EPIC-09/D9), wired from
 * `@waldo/core/stock`. `undefined` until the lane replaces it: its routes
 * answer `unavailable`.
 */
export const recipes: StockRecipeDeps | undefined = undefined;
