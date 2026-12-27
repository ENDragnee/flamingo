import { type Db, type Prisma, type RecordChanged, type Tx, versionedUpdate } from "@waldo/db";
import { newId, type Result } from "@waldo/shared";

export const CATEGORY_SELECT = {
  id: true,
  name: true,
  parentId: true,
  sortOrder: true,
  version: true,
} as const satisfies Prisma.MenuCategorySelect;
export type CategoryRow = Prisma.MenuCategoryGetPayload<{ select: typeof CATEGORY_SELECT }>;

/** Categories in group order: `sortOrder`, then name. */
const CATEGORY_ORDER: Prisma.MenuCategoryOrderByWithRelationInput[] = [
  { sortOrder: "asc" },
  { name: "asc" },
  { id: "asc" },
];

/** Every category, by `sortOrder`, then name. */
export function categoryRows(db: Db | Tx): Promise<CategoryRow[]> {
  return db.menuCategory.findMany({ select: CATEGORY_SELECT, orderBy: CATEGORY_ORDER });
}

export function findCategory(tx: Tx, id: string): Promise<CategoryRow | null> {
  return tx.menuCategory.findUnique({ where: { id }, select: CATEGORY_SELECT });
}

export function getCategory(tx: Tx, id: string): Promise<CategoryRow> {
  return tx.menuCategory.findUniqueOrThrow({ where: { id }, select: CATEGORY_SELECT });
}

export function insertCategory(
  tx: Tx,
  category: { name: string; parentId: string | null; sortOrder: number },
): Promise<CategoryRow> {
  return tx.menuCategory.create({
    data: {
      id: newId(),
      name: category.name,
      parentId: category.parentId,
      sortOrder: category.sortOrder,
    },
    select: CATEGORY_SELECT,
  });
}

/** Saves a category while it still has `version`, and bumps the version (DEC-0020). */
export function updateCategoryRow(
  tx: Tx,
  id: string,
  version: number,
  data: { name: string; parentId: string | null; sortOrder?: number },
): Promise<Result<unknown, RecordChanged>> {
  return versionedUpdate(tx.menuCategory, { id, version, data });
}

/**
 * Makes moves wait for each other, so two admins cannot each nest one
 * category in the other at the same time and leave a tree two levels deep.
 */
export async function lockTree(tx: Tx): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('menu-category-tree'))`;
}

/** The category a category would sit in: its id and its own parent. */
export function findParent(
  tx: Tx,
  id: string,
): Promise<{ id: string; parentId: string | null } | null> {
  return tx.menuCategory.findUnique({ where: { id }, select: { id: true, parentId: true } });
}

/** Whether the category `id` holds sub-categories. */
export async function hasChildren(tx: Tx, id: string): Promise<boolean> {
  return (await tx.menuCategory.count({ where: { parentId: id } })) > 0;
}

/** The `sortOrder` after the last of the group under `parentId`. */
export async function nextSortOrder(tx: Tx, parentId: string | null): Promise<number> {
  const last = await tx.menuCategory.aggregate({
    where: { parentId },
    _max: { sortOrder: true },
  });
  return (last._max.sortOrder ?? -1) + 1;
}

/** A category's group: its parent's id and name, or `null` when there is no such category. */
export function findGroupOf(
  tx: Tx,
  id: string,
): Promise<{ parentId: string | null; parent: { name: string } | null } | null> {
  return tx.menuCategory.findUnique({
    where: { id },
    select: { parentId: true, parent: { select: { name: true } } },
  });
}

/** The ids of the group under `parentId`, in order. */
export async function groupIds(tx: Tx, parentId: string | null): Promise<string[]> {
  const siblings = await tx.menuCategory.findMany({
    where: { parentId },
    select: { id: true },
    orderBy: CATEGORY_ORDER,
  });
  return siblings.map(({ id }) => id);
}

export async function setCategorySortOrder(tx: Tx, id: string, sortOrder: number): Promise<void> {
  await tx.menuCategory.update({ where: { id }, data: { sortOrder } });
}

export async function categoryExists(tx: Tx, id: string): Promise<boolean> {
  return (await tx.menuCategory.count({ where: { id } })) === 1;
}
