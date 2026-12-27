import type { MenuModuleDeps } from "@waldo/api";
import {
  addCategory,
  addItem,
  addServe,
  deleteItem,
  listCategories,
  listItems,
  listOrderable,
  reorderCategories,
  reorderServes,
  retireServe,
  setHidden,
  setSoldOut,
  updateCategory,
  updateItem,
  updateServe,
} from "@waldo/core/menu";
import { contextFor } from "@/server/context";
import { menuCache } from "@/server/menu-cache";

/**
 * The menu module's use cases for `@waldo/api` (EPIC-11/D5). Its wiring is
 * moved here as it was; FEATURE-1103 moves the module itself.
 */
export const menu: MenuModuleDeps = {
  listOrderable: (actor) => listOrderable(contextFor(actor), menuCache),
  listCategories: (actor) => listCategories(contextFor(actor)),
  createCategory: (actor, input, headers) => addCategory(contextFor(actor, headers), input),
  updateCategory: (actor, id, input, headers) =>
    updateCategory(contextFor(actor, headers), id, input),
  reorderCategories: (actor, input, headers) =>
    reorderCategories(contextFor(actor, headers), input),
  listItems: (actor) => listItems(contextFor(actor)),
  createItem: (actor, input, headers) => addItem(contextFor(actor, headers), input),
  updateItem: (actor, id, input, headers) => updateItem(contextFor(actor, headers), id, input),
  addServe: (actor, itemId, input, headers) => addServe(contextFor(actor, headers), itemId, input),
  updateServe: (actor, itemId, serveId, input, headers) =>
    updateServe(contextFor(actor, headers), itemId, serveId, input),
  reorderServes: (actor, itemId, input, headers) =>
    reorderServes(contextFor(actor, headers), itemId, input),
  retireServe: (actor, itemId, serveId, headers) =>
    retireServe(contextFor(actor, headers), itemId, serveId),
  setSoldOut: (actor, id, input, headers) => setSoldOut(contextFor(actor, headers), id, input),
  setHidden: (actor, id, input, headers) => setHidden(contextFor(actor, headers), id, input),
  deleteItem: (actor, id, headers) => deleteItem(contextFor(actor, headers), id),
};
