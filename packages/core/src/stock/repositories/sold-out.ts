import type { Db, Prisma, Tx } from "@waldo/db";
import type { ServingComponent } from "../domain/servings";

/**
 * Which menu items a sold-out pass covers (EPIC-09/D5): those whose live
 * serves use one of the given stock items, the given items, or every item
 * with a live serve (the `stock-sync` job, D19).
 */
export type SoldOutScope =
  | { stockItemIds: readonly string[] }
  | { menuItemIds: readonly string[] }
  | "all";

/** A menu item's stored reason and its live serves with their recipes and stock now. */
export interface SoldOutRow {
  id: string;
  name: string;
  soldOutReason: "manual" | "out_of_stock" | null;
  serves: {
    serveId: string;
    components: (ServingComponent & { name: string })[];
  }[];
}

function whereOf(scope: SoldOutScope): Prisma.MenuItemWhereInput {
  if (scope === "all") return {};
  if ("menuItemIds" in scope) return { id: { in: [...scope.menuItemIds] } };
  return {
    serves: {
      some: {
        retiredAt: null,
        components: { some: { stockItemId: { in: [...scope.stockItemIds] } } },
      },
    },
  };
}

/**
 * The facts the sold-out verdict reads (D5) for the items in `scope` that
 * have a live serve: every live serve, tracked or not, with its components
 * and their stock. One query; read inside a movement's transaction it sees
 * the movement.
 */
export async function soldOutRows(db: Db | Tx, scope: SoldOutScope): Promise<SoldOutRow[]> {
  if (scope !== "all") {
    const ids = "menuItemIds" in scope ? scope.menuItemIds : scope.stockItemIds;
    if (ids.length === 0) return [];
  }
  const items = await db.menuItem.findMany({
    where: { AND: [whereOf(scope), { serves: { some: { retiredAt: null } } }] },
    select: {
      id: true,
      name: true,
      soldOutReason: true,
      serves: {
        where: { retiredAt: null },
        select: {
          id: true,
          components: {
            select: {
              stockItemId: true,
              quantity: true,
              stockItem: { select: { name: true, lossBp: true, onHand: true } },
            },
            orderBy: { stockItemId: "asc" },
          },
        },
        orderBy: { id: "asc" },
      },
    },
    orderBy: { id: "asc" },
  });
  return items.map((item) => ({
    id: item.id,
    name: item.name,
    soldOutReason: item.soldOutReason,
    serves: item.serves.map((serve) => ({
      serveId: serve.id,
      components: serve.components.map((component) => ({
        stockItemId: component.stockItemId,
        quantity: component.quantity,
        name: component.stockItem.name,
        lossBp: component.stockItem.lossBp,
        onHand: component.stockItem.onHand,
      })),
    })),
  }));
}
