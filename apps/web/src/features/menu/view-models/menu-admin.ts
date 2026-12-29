import type { MenuCategory, MenuItem, MenuServe } from "@waldo/api-client";

/** What an item's one serve is called when admin gave only a price (EPIC-02/D2). */
export const ONLY_SERVE = "Regular";

const byOrder = <T extends { sortOrder: number; name: string }>(a: T, b: T) =>
  a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);

/** Categories with one parent, in order: the ones that can change places. */
export function siblings(
  categories: readonly MenuCategory[],
  parentId: string | null,
): MenuCategory[] {
  return categories.filter((category) => category.parentId === parentId).sort(byOrder);
}

/** Categories in menu order: each top-level one, then those inside it. */
export function orderCategories(categories: readonly MenuCategory[]): MenuCategory[] {
  return siblings(categories, null).flatMap((category) => [
    category,
    ...siblings(categories, category.id),
  ]);
}

export interface MenuFilter {
  /** Words to find in an item's name, description or tags. */
  search: string;
  /** One category and those inside it, or `null` for all. */
  categoryId: string | null;
}

/** Whether an item's name, description or tags hold every word searched for. */
export function itemMatches(
  { name, description, tags }: Pick<MenuItem, "name" | "description" | "tags">,
  search: string,
): boolean {
  const text = [name, description, ...tags].join(" ").toLowerCase();
  return search
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

export interface MenuSection {
  id: string;
  name: string;
  /** The top-level category it sits inside. */
  parentName: string | null;
  items: MenuItem[];
}

/** The items a filter leaves, under their categories in menu order; empty categories are left out. */
export function menuSections(
  categories: readonly MenuCategory[],
  items: readonly MenuItem[],
  { search, categoryId }: MenuFilter,
): MenuSection[] {
  const found = items.filter((item) => itemMatches(item, search));
  return orderCategories(categories)
    .filter(({ id, parentId }) => !categoryId || id === categoryId || parentId === categoryId)
    .map((category) => ({
      id: category.id,
      name: category.name,
      parentName: categories.find(({ id }) => id === category.parentId)?.name ?? null,
      items: found.filter((item) => item.categoryId === category.id).sort(byOrder),
    }))
    .filter((section) => section.items.length > 0);
}

/** The serves that can be ordered, in order. The list also has retired ones, kept for past bills. */
export const liveServes = (item: MenuItem): MenuServe[] =>
  item.serves.filter(({ retiredAt }) => retiredAt === null).sort(byOrder);

/** An item's prices in order. A lone "Regular" serve has no name to show. */
export function servePrices(item: MenuItem): { id: string; name: string | null; price: number }[] {
  const serves = liveServes(item);
  return serves.map(({ id, name, price }) => ({
    id,
    name: serves.length === 1 && name === ONLY_SERVE ? null : name,
    price,
  }));
}

export interface ItemStatus {
  label: string;
  tone: "ready" | "trouble" | "neutral";
}

/** Whether guests can order it. Hidden wins: a hidden item is on no menu at all (EPIC-02/D4). */
export function itemStatus({ hiddenAt, soldOutReason }: MenuItem): ItemStatus {
  if (hiddenAt) return { label: "Hidden", tone: "neutral" };
  if (soldOutReason === "out_of_stock") return { label: "Out of stock", tone: "trouble" };
  if (soldOutReason) return { label: "Sold out", tone: "trouble" };
  return { label: "Available", tone: "ready" };
}
