import type { OrderableItem, OrderableMenu, OrderableServe } from "@waldo/api-client";
import { ONLY_SERVE } from "@/shared/serves";
import { itemMatches, type MenuFilter } from "./menu-admin";

export interface OrderableSection {
  id: string;
  name: string;
  /** The top-level category it sits inside. */
  parentName: string | null;
  items: OrderableItem[];
}

/** Every category with something to order, each followed by those inside it, in menu order. */
export function orderableSections({ categories }: OrderableMenu): OrderableSection[] {
  return categories
    .flatMap(({ children, ...category }) => [
      { ...category, parentName: null },
      ...children.map((child) => ({ ...child, parentName: category.name })),
    ])
    .filter(({ items }) => items.length > 0);
}

/** The categories to filter by: those with items, in themselves or in one inside them. */
export function orderableCategories({ categories }: OrderableMenu): { id: string; name: string }[] {
  return categories.flatMap((category) => {
    const children = category.children.filter(({ items }) => items.length > 0);
    return category.items.length > 0 || children.length > 0 ? [category, ...children] : [];
  });
}

/** The sections a filter leaves. A category that has left the menu filters nothing. */
export function findOrderable(
  menu: OrderableMenu,
  { search, categoryId }: MenuFilter,
): OrderableSection[] {
  const chosen = menu.categories
    .flatMap((category) => [
      { id: category.id, within: [category.id, ...category.children.map(({ id }) => id)] },
      ...category.children.map(({ id }) => ({ id, within: [id] })),
    ])
    .find(({ id }) => id === categoryId);
  return orderableSections(menu)
    .filter(({ id }) => !chosen || chosen.within.includes(id))
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => itemMatches(item, search)),
    }))
    .filter(({ items }) => items.length > 0);
}

/** How many of each serve are in the round, by serve id. */
export type Quantities = Readonly<Record<string, number>>;

/** How many of an item are in the round, over all its serves. */
export const itemQuantity = ({ serves }: OrderableItem, quantities: Quantities): number =>
  serves.reduce((total, { id }) => total + (quantities[id] ?? 0), 0);

/** What staff call an item's serve: "Tej", or "Rift Valley red, Glass". */
export function serveLabel({ name, serves }: OrderableItem, serve: OrderableServe): string {
  return serves.length === 1 && serve.name === ONLY_SERVE ? name : `${name}, ${serve.name}`;
}

/** The lowest price an item can be ordered at. */
export const lowestPrice = ({ serves }: OrderableItem): number =>
  Math.min(...serves.map(({ price }) => price));
