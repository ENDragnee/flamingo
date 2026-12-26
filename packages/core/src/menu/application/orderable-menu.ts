import type { OrderableItem, OrderableMenu } from "@waldo/contracts";
import type { Ctx } from "../../context";
import { SERVE_ORDER } from "./item-view";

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
  const [categories, items] = await Promise.all([
    ctx.db.menuCategory.findMany({
      select: { id: true, name: true, parentId: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }, { id: "asc" }],
    }),
    ctx.db.menuItem.findMany({
      where: { hiddenAt: null, serves: { some: { retiredAt: null } } },
      select: {
        id: true,
        categoryId: true,
        name: true,
        description: true,
        station: true,
        tags: true,
        soldOutReason: true,
        serves: {
          where: { retiredAt: null },
          select: { id: true, name: true, price: true },
          orderBy: SERVE_ORDER,
        },
      },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }, { id: "asc" }],
    }),
  ]);

  const itemsOf = new Map<string, OrderableItem[]>();
  for (const { categoryId, soldOutReason, ...item } of items) {
    const listed = { ...item, soldOut: soldOutReason !== null };
    itemsOf.set(categoryId, [...(itemsOf.get(categoryId) ?? []), listed]);
  }
  const group = ({ id, name }: { id: string; name: string }) => ({
    id,
    name,
    items: itemsOf.get(id) ?? [],
  });

  return {
    categories: categories
      .filter(({ parentId }) => parentId === null)
      .map((top) => ({
        ...group(top),
        children: categories
          .filter(({ parentId }) => parentId === top.id)
          .map(group)
          .filter(({ items: listed }) => listed.length > 0),
      }))
      .filter(({ items: listed, children }) => listed.length > 0 || children.length > 0),
  };
}
