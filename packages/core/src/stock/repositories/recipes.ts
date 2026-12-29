import type { Db, Prisma, Tx } from "@waldo/db";

type Station = "bar" | "kitchen";

/**
 * Recipes per serve (EPIC-09/D9): the `ServeComponent` rows of a serve,
 * read with their stock items, and replaced as a whole. `menu` keeps every
 * write of `MenuItem` and `MenuServe`; a recipe only reads them.
 */

const COMPONENTS = {
  select: {
    stockItemId: true,
    quantity: true,
    stockItem: {
      select: { name: true, unit: true, archivedAt: true, lossBp: true, onHand: true },
    },
  },
  orderBy: [{ stockItem: { name: "asc" } }, { stockItemId: "asc" }],
} as const satisfies Prisma.MenuServe$componentsArgs;

/** One component of a recipe, with its stock item now. */
export interface RecipeComponentRow {
  stockItemId: string;
  quantity: number;
  name: string;
  unit: "ml" | "g" | "piece";
  archivedAt: Date | null;
  lossBp: number;
  onHand: number;
}

/** A menu item with its live serves in their order, each with its recipe. */
export interface RecipeItemRow {
  id: string;
  name: string;
  station: Station;
  serves: { id: string; name: string; version: number; components: RecipeComponentRow[] }[];
}

type ComponentPayload = Prisma.ServeComponentGetPayload<typeof COMPONENTS>;

function toComponent(row: ComponentPayload): RecipeComponentRow {
  return {
    stockItemId: row.stockItemId,
    quantity: row.quantity,
    name: row.stockItem.name,
    unit: row.stockItem.unit,
    archivedAt: row.stockItem.archivedAt,
    lossBp: row.stockItem.lossBp,
    onHand: row.stockItem.onHand,
  };
}

/**
 * The menu item and each of its live serves with its recipe (D9), or `null`
 * for an unknown item. A hidden item is read too: admin sets recipes on it.
 * Read inside a save's transaction, it sees the save.
 */
export async function recipeItem(db: Db | Tx, itemId: string): Promise<RecipeItemRow | null> {
  const item = await db.menuItem.findUnique({
    where: { id: itemId },
    select: {
      id: true,
      name: true,
      station: true,
      serves: {
        where: { retiredAt: null },
        select: { id: true, name: true, version: true, components: COMPONENTS },
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      },
    },
  });
  if (!item) return null;
  return {
    id: item.id,
    name: item.name,
    station: item.station,
    serves: item.serves.map((serve) => ({
      id: serve.id,
      name: serve.name,
      version: serve.version,
      components: serve.components.map(toComponent),
    })),
  };
}

/** The serve's recipe now, for the audit entry's `before`. */
export async function serveComponents(db: Db | Tx, serveId: string): Promise<RecipeComponentRow[]> {
  const rows = await db.serveComponent.findMany({
    where: { serveId },
    ...COMPONENTS,
  });
  return rows.map(toComponent);
}

/** Replaces the serve's recipe with `components`; none leaves it untracked. */
export async function replaceComponents(
  tx: Tx,
  serveId: string,
  components: readonly { stockItemId: string; quantity: number }[],
): Promise<void> {
  await tx.serveComponent.deleteMany({ where: { serveId } });
  if (components.length === 0) return;
  await tx.serveComponent.createMany({
    data: components.map(({ stockItemId, quantity }) => ({ serveId, stockItemId, quantity })),
  });
}
