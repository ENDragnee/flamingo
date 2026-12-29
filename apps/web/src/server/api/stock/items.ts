import type { StockItemDeps } from "@waldo/api";
import {
  archiveStockItem,
  createStockItem,
  getStockItem,
  listStockItems,
  restoreStockItem,
  updateStockItem,
} from "@waldo/core/stock";
import { contextFor } from "@/server/context";

/** Stock items (FEATURE-0902; EPIC-09/D12, D14), wired from `@waldo/core/stock`. */
export const items: StockItemDeps = {
  list: (actor, query, headers) => listStockItems(contextFor(actor, headers), query),
  get: (actor, id, headers) => getStockItem(contextFor(actor, headers), id),
  create: (actor, input, headers) => createStockItem(contextFor(actor, headers), input),
  update: (actor, id, input, headers) => updateStockItem(contextFor(actor, headers), id, input),
  archive: (actor, id, input, headers) => archiveStockItem(contextFor(actor, headers), id, input),
  restore: (actor, id, input, headers) => restoreStockItem(contextFor(actor, headers), id, input),
};
