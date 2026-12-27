import type { OrderableItem, OrderableMenu } from "@waldo/contracts";

/** A category as the orderable menu reads it. */
export interface OrderableCategoryRow {
  id: string;
  name: string;
  parentId: string | null;
}

/** An item as the orderable menu reads it: shown, with its live serves in order. */
export type OrderableItemRow = Omit<OrderableItem, "soldOut"> & {
  categoryId: string;
  soldOutReason: string | null;
};

/**
 * The menu every ordering screen shows (EPIC-02/D5), from the categories in
 * order and the shown items in order: top-level categories, each with its
 * own items and its sub-categories (one level). Sold-out items stay, marked,
 * because they are listed but cannot be added. Categories with nothing to
 * order are left out.
 */
export function orderableMenu(
  categories: readonly OrderableCategoryRow[],
  items: readonly OrderableItemRow[],
): OrderableMenu {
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
