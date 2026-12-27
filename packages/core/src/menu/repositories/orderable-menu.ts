import type { Db, Tx } from "@waldo/db";
import { SERVE_ORDER } from "./items";

/**
 * What the orderable menu is built from, read together: every category in
 * order, and the items that are shown and have a live serve, each with its
 * live serves in order.
 */
export async function orderableRows(db: Db | Tx) {
  const [categories, items] = await Promise.all([
    db.menuCategory.findMany({
      select: { id: true, name: true, parentId: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }, { id: "asc" }],
    }),
    db.menuItem.findMany({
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
  return { categories, items };
}
