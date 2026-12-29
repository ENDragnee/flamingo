import type { StockHistoryDeps } from "@waldo/api";
import { stockHistory } from "@waldo/core/stock";
import { contextFor } from "@/server/context";

/**
 * The item's history (FEATURE-0906; EPIC-09/D14), wired from
 * `@waldo/core/stock`: a read, so the plain request context, with no
 * tracking.
 */
export const history: StockHistoryDeps = {
  movements: (actor, id, query, headers) => stockHistory(contextFor(actor, headers), id, query),
};
