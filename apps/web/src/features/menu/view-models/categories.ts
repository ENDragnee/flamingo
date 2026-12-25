import type { MenuCategory, ReorderMenuCategories } from "@/shared/pending-api/menu";
import { refusalOf as sharedRefusalOf, type Refusal } from "@/shared/api-refusal";
import { siblings } from "./menu-admin";

/** The refusal for a category call that failed, in the menu screen's words. */
export function categoryRefusalOf(error: unknown): Refusal {
  return sharedRefusalOf(error, {
    changedElsewhere: "Someone else changed the categories since the page loaded. Reload the page.",
    notFound: "This category no longer exists. Reload the page.",
  });
}

/** `ids` with one moved to where another is. */
export function moveTo(ids: readonly string[], id: string, targetId: string): string[] {
  const to = ids.indexOf(targetId);
  if (to === -1 || !ids.includes(id)) return [...ids];
  const next = ids.filter((other) => other !== id);
  next.splice(to, 0, id);
  return next;
}

/** The categories as they will be once `order` is saved, so a drop shows at once. */
export function withOrder(
  categories: readonly MenuCategory[],
  order: ReorderMenuCategories | undefined,
): MenuCategory[] {
  if (!order) return [...categories];
  return categories.map((category) => {
    const place = category.parentId === order.parentId ? order.ids.indexOf(category.id) : -1;
    return place === -1 ? category : { ...category, sortOrder: place };
  });
}

/**
 * The categories one may go inside: top-level ones other than itself. None
 * when it has categories of its own, since they go one level deep (EPIC-02/D3).
 */
export function possibleParents(
  categories: readonly MenuCategory[],
  ownId?: string,
): MenuCategory[] {
  if (ownId && categories.some(({ parentId }) => parentId === ownId)) return [];
  return siblings(categories, null).filter(({ id }) => id !== ownId);
}
