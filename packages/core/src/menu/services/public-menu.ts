import type { OrderableMenu, PublicMenu, PublicMenuItem } from "@waldo/contracts";
import type { Db } from "@waldo/db";
import { orderableMenu } from "../domain/orderable-menu";
import { orderableRows } from "../repositories/orderable-menu";
import type { OrderableMenuCache } from "./orderable-menu";

/**
 * The menu a guest sees on `/menu` and `/t/[qrCode]` (EPIC-08/D18, D20).
 * It is the orderable menu every ordering screen shows: hidden items and
 * retired serves are left out, sold-out items stay, marked, and categories
 * with nothing to order are left out. A guest has no actor, so there is no
 * access check.
 *
 * It reads the same kept copy as `listOrderable` when the app passes
 * `cache` (the Redis menu, ARCH-006 §4), which every menu write clears
 * after commit. Each field is copied by name into the public contract, so
 * a field added to the staff menu (such as `station`, or a serve's id)
 * never reaches a guest.
 */
export async function publicMenu(db: Db, cache?: OrderableMenuCache): Promise<PublicMenu> {
  const load = async () => {
    const { categories, items } = await orderableRows(db);
    return orderableMenu(categories, items);
  };
  const menu = cache ? await cache.orderable(load) : await load();
  return toPublicMenu(menu);
}

type OrderableItem = OrderableMenu["categories"][number]["items"][number];

const publicItem = ({
  id,
  name,
  description,
  tags,
  soldOut,
  serves,
}: OrderableItem): PublicMenuItem => ({
  id,
  name,
  description,
  tags,
  soldOut,
  serves: serves.map((serve) => ({ name: serve.name, price: serve.price })),
});

function toPublicMenu(menu: OrderableMenu): PublicMenu {
  return {
    categories: menu.categories.map((category) => ({
      id: category.id,
      name: category.name,
      items: category.items.map(publicItem),
      children: category.children.map((child) => ({
        id: child.id,
        name: child.name,
        items: child.items.map(publicItem),
      })),
    })),
  };
}
