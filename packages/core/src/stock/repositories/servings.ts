import type { Db, Prisma, Tx } from "@waldo/db";
import type { ServingComponent } from "../domain/servings";

/**
 * Which serves a servings-left read covers (EPIC-09/D4): the given serves,
 * the serves whose recipe uses one of the given stock items, or every one.
 */
export type ServingScope =
  | { serveIds: readonly string[] }
  | { stockItemIds: readonly string[] }
  | "all";

/** A live serve of a shown item with its recipe and each component's stock now. */
export interface ServingRow {
  serveId: string;
  menuItemId: string;
  components: (ServingComponent & { name: string })[];
}

const COMPONENTS = {
  select: {
    stockItemId: true,
    quantity: true,
    stockItem: { select: { name: true, lossBp: true, onHand: true } },
  },
  orderBy: { stockItemId: "asc" },
} as const satisfies Prisma.MenuServe$componentsArgs;

function whereOf(scope: ServingScope): Prisma.MenuServeWhereInput {
  if (scope === "all") return {};
  if ("serveIds" in scope) return { id: { in: [...scope.serveIds] } };
  return { components: { some: { stockItemId: { in: [...scope.stockItemIds] } } } };
}

/**
 * The live serves of shown items in `scope` that have a recipe, with their
 * components (D4): one query over `MenuServe`, `ServeComponent` and
 * `StockItem`, uncached (D20). A serve with no recipe is not tracked and is
 * left out. Read inside a movement's transaction, `onHand` is the amount
 * after it.
 */
export async function servingRows(db: Db | Tx, scope: ServingScope): Promise<ServingRow[]> {
  if (scope !== "all") {
    const ids = "serveIds" in scope ? scope.serveIds : scope.stockItemIds;
    if (ids.length === 0) return [];
  }
  const serves = await db.menuServe.findMany({
    where: {
      AND: [
        whereOf(scope),
        { retiredAt: null, item: { hiddenAt: null }, components: { some: {} } },
      ],
    },
    select: { id: true, itemId: true, components: COMPONENTS },
    orderBy: { id: "asc" },
  });
  return serves.map((serve) => ({
    serveId: serve.id,
    menuItemId: serve.itemId,
    components: serve.components.map((component) => ({
      stockItemId: component.stockItemId,
      quantity: component.quantity,
      name: component.stockItem.name,
      lossBp: component.stockItem.lossBp,
      onHand: component.stockItem.onHand,
    })),
  }));
}
