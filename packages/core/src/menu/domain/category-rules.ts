import type { DomainError } from "../../context";

/** What the nesting check needs to know about a category and where it would go. */
export interface NestingFacts {
  /** The category being placed; `null` when it is being created. */
  id: string | null;
  /** It already has sub-categories. */
  hasChildren: boolean;
  /** The category it would sit in, or `null` for the top level. */
  parent: { id: string; parentId: string | null } | null;
}

const refused = (message: string): DomainError => ({
  code: "validation",
  message,
  fields: [{ field: "parentId", messages: [message] }],
});

/**
 * Menus nest categories one level (EPIC-02/D3): a category may sit only in a
 * top-level category, and one that holds sub-categories stays top-level. The
 * schema allows deeper trees, so this check is the only thing that keeps
 * them flat. Returns the refusal, or `null` when the placement is allowed.
 */
export function nestingError({ id, hasChildren, parent }: NestingFacts): DomainError | null {
  if (parent === null) return null;
  if (parent.id === id) return refused("A category cannot sit inside itself");
  if (parent.parentId !== null) {
    return refused("That category is already inside another; menus nest only one level");
  }
  if (hasChildren) {
    return refused("This category holds other categories, so it must stay at the top level");
  }
  return null;
}

/**
 * A reorder names one sibling group, every member once (EPIC-02/D3).
 * `siblings` are the ids that share the group's parent now.
 */
export function isWholeSiblingGroup(ids: readonly string[], siblings: readonly string[]): boolean {
  if (ids.length !== siblings.length) return false;
  const group = new Set(siblings);
  return ids.every((id) => group.has(id));
}

/**
 * Categories in menu order (EPIC-02/D3): each top-level category followed by
 * its sub-categories, keeping the order `rows` come in inside each group.
 */
export function inMenuOrder<T extends { id: string; parentId: string | null }>(rows: T[]): T[] {
  const children = new Map<string, T[]>();
  for (const row of rows) {
    if (row.parentId !== null) {
      children.set(row.parentId, [...(children.get(row.parentId) ?? []), row]);
    }
  }
  return rows
    .filter((row) => row.parentId === null)
    .flatMap((top) => [top, ...(children.get(top.id) ?? [])]);
}
