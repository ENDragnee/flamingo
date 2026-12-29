import type { StockServingsDeps } from "@waldo/api";
import { servingsLeftFor } from "@waldo/core/stock";
import { contextFor } from "@/server/context";
import { venueFlag } from "@/server/feature-flags";

/**
 * Servings left (FEATURE-0904; EPIC-09/D4), wired from `@waldo/core/stock`
 * with the venue's tracking, `venueFlag("stock")` (D10), the same value
 * `core`'s hooks read, whoever asks.
 */
export const servings: StockServingsDeps = {
  servingsLeft: (actor, headers) =>
    servingsLeftFor({ ...contextFor(actor, headers), stockTracking: () => venueFlag("stock") }),
};
