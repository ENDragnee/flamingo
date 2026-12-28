import type { MenuCategory } from "@waldo/api-client";
import { orderRefusalOf, refusalOf, type Refusal } from "@/shared/api-refusal";
import { siblings } from "./menu-admin";

const WORDS = {
  changedElsewhere: "Someone else changed the categories since the page loaded. Reload the page.",
  notFound: "This category no longer exists. Reload the page.",
};

/** The refusal for a category call that failed, in the menu screen's words. */
export const categoryRefusalOf = (error: unknown): Refusal => refusalOf(error, WORDS);

/** The same, for a new order. */
export const categoryOrderRefusalOf = (error: unknown): Refusal => orderRefusalOf(error, WORDS);

/** `ids` with one moved to where another is. */
export function moveTo(ids: readonly string[], id: string, targetId: string): string[] {
  const to = ids.indexOf(targetId);
  if (to === -1 || !ids.includes(id)) return [...ids];
  const next = ids.filter((other) => other !== id);
  next.splice(to, 0, id);
  return next;
}

/** The categories as they will be once a group's new order is saved, so a drop shows at once. */
export function withOrder(
  categories: readonly MenuCategory[],
  ids: readonly string[] | undefined,
): MenuCategory[] {
  if (!ids) return [...categories];
  return categories.map((category) => {
    const place = ids.indexOf(category.id);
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
