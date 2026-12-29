import type { StockRecipeDeps } from "@waldo/api";
import type { StaffActor } from "@waldo/capabilities";
import { listRecipes, setRecipe, type StockCtx } from "@waldo/core/stock";
import { contextFor } from "@/server/context";
import { venueFlag } from "@/server/feature-flags";

/** A request's context with the venue's stock tracking (EPIC-09/D10). */
const stockContextFor = (actor: StaffActor, headers: Headers): StockCtx => ({
  ...contextFor(actor, headers),
  stockTracking: () => venueFlag("stock"),
});

/**
 * Recipes per serve (FEATURE-0903; EPIC-09/D9), wired from
 * `@waldo/core/stock`. A save works the item's sold out out again while
 * the venue tracks stock.
 */
export const recipes: StockRecipeDeps = {
  list: (actor, query, headers) => listRecipes(stockContextFor(actor, headers), query),
  set: (actor, serveId, input, headers) =>
    setRecipe(stockContextFor(actor, headers), serveId, input),
};
