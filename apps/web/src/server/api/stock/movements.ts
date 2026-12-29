import type { StockMovementDeps } from "@waldo/api";
import type { StaffActor } from "@waldo/capabilities";
import { countStock, receiveStock, wasteStock, type StockCtx } from "@waldo/core/stock";
import { contextFor } from "@/server/context";
import { venueFlag } from "@/server/feature-flags";

/**
 * Deliveries, waste and counts (FEATURE-0905; EPIC-09/D13), wired from
 * `@waldo/core/stock`. Each moves stock, so its context carries the
 * venue's tracking, `venueFlag("stock")` (D10): the sold out is worked out
 * again only while it is on.
 */
const stockContextFor = (actor: StaffActor, headers: Headers): StockCtx => ({
  ...contextFor(actor, headers),
  stockTracking: () => venueFlag("stock"),
});

export const movements: StockMovementDeps = {
  receive: (actor, id, input, headers) => receiveStock(stockContextFor(actor, headers), id, input),
  waste: (actor, id, input, headers) => wasteStock(stockContextFor(actor, headers), id, input),
  count: (actor, id, input, headers) => countStock(stockContextFor(actor, headers), id, input),
};
