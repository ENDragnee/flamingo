import type { OrderableMenu } from "@waldo/contracts";
import type { Ctx } from "../../context";
import { orderableMenu } from "../domain/orderable-menu";
import { orderableRows } from "../repositories/orderable-menu";

const VIEW = "menu.item.view";

/**
 * The menu every ordering screen shows (EPIC-02/D5): top-level categories in
 * order, each with its own items and its sub-categories (one level), items
 * by `sortOrder` then name, each with its live serves in order. Hidden items
 * and retired serves are left out; sold-out items stay, marked, because they
 * are listed but cannot be added. Categories with nothing to order are left
 * out.
 *
 * The menu is the same for every caller, so the app may pass `cache` to
 * keep it (ARCH-006 §4). The access check runs first either way. Every menu
 * write clears it after commit (`{ kind: "menu" }`), so sold out stays
 * current.
 */
export async function listOrderable(ctx: Ctx, cache?: OrderableMenuCache): Promise<OrderableMenu> {
  ctx.access.assert(ctx.actor, VIEW);
  return cache ? cache.orderable(() => readOrderable(ctx)) : readOrderable(ctx);
}

/**
 * Where the app keeps the orderable menu between requests: `orderable`
 * returns the kept copy, or reads it with `load` and keeps that.
 */
export interface OrderableMenuCache {
  orderable(load: () => Promise<OrderableMenu>): Promise<OrderableMenu>;
}

async function readOrderable(ctx: Ctx): Promise<OrderableMenu> {
  const { categories, items } = await orderableRows(ctx.db);
  return orderableMenu(categories, items);
}
