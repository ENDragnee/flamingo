import type {
  AuditAction,
  CreateMenuCategory,
  MenuCategoryView,
  ReorderMenuCategories,
  UpdateMenuCategory,
} from "@waldo/contracts";
import { Prisma, versionedUpdate, withTx, type Tx } from "@waldo/db";
import { err, isUuid, newId, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { isWholeSiblingGroup, nestingError } from "../domain/category-rules";
import { isUniqueViolation } from "./db-errors";
import { signalled } from "./signals";

const MANAGE = "menu.item.manage";

const NOT_FOUND: DomainError = { code: "not_found", message: "No such category" };
const NAME_TAKEN: DomainError = {
  code: "conflict",
  message: "A category with this name already exists",
  fields: [{ field: "name", messages: ["A category with this name already exists"] }],
};
const NO_SUCH_PARENT: DomainError = {
  code: "validation",
  message: "Some fields are not valid",
  fields: [{ field: "parentId", messages: ["No such category"] }],
};
const NOT_ONE_GROUP: DomainError = {
  code: "validation",
  message: "Give every category of one group, each once",
  fields: [{ field: "ids", messages: ["Give every category of one group, each once"] }],
};

const CATEGORY_SELECT = {
  id: true,
  name: true,
  parentId: true,
  sortOrder: true,
  version: true,
} as const satisfies Prisma.MenuCategorySelect;
type CategoryRow = Prisma.MenuCategoryGetPayload<{ select: typeof CATEGORY_SELECT }>;

/**
 * Every category, in menu order: each top-level category followed by its
 * sub-categories, each group by `sortOrder`, then name.
 */
export async function listCategories(ctx: Ctx): Promise<MenuCategoryView[]> {
  ctx.access.assert(ctx.actor, MANAGE);
  const rows = await ctx.db.menuCategory.findMany({
    select: CATEGORY_SELECT,
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }, { id: "asc" }],
  });
  return inMenuOrder(rows);
}

/**
 * Adds a category at the end of its group, at the top level or inside a
 * top-level category. Refuses a name another category has (in any case).
 */
export async function addCategory(
  ctx: Ctx,
  input: CreateMenuCategory,
): Promise<Result<MenuCategoryView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  if (input.parentId !== null && !isUuid(input.parentId)) return err(NO_SUCH_PARENT);

  let result: Result<MenuCategoryView, DomainError>;
  try {
    result = await withTx(ctx.db, async (tx): Promise<Result<MenuCategoryView, DomainError>> => {
      await lockTree(tx);
      const placed = await checkPlacement(tx, null, input.parentId);
      if (placed) return err(placed);
      const created = await tx.menuCategory.create({
        data: {
          id: newId(),
          name: input.name,
          parentId: input.parentId,
          sortOrder: await nextSortOrder(tx, input.parentId),
        },
        select: CATEGORY_SELECT,
      });
      await record(ctx, tx, "menu.category-created", null, created);
      return signalled(ctx, ok(created), ({ id }) => id);
    });
  } catch (error) {
    if (isUniqueViolation(error, "MenuCategory_name_key")) return err(NAME_TAKEN);
    throw error;
  }
  return result;
}

/**
 * Renames a category or moves it to another group, where it goes last.
 * Refused with `record_changed` when it changed since the editor loaded
 * `version` (DEC-0020), and when the move would nest it more than one level
 * (EPIC-02/D3).
 */
export async function updateCategory(
  ctx: Ctx,
  id: string,
  input: UpdateMenuCategory,
): Promise<Result<MenuCategoryView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  if (!isUuid(id)) return err(NOT_FOUND);
  if (input.parentId !== null && !isUuid(input.parentId)) return err(NO_SUCH_PARENT);

  let result: Result<MenuCategoryView, DomainError>;
  try {
    result = await withTx(ctx.db, async (tx): Promise<Result<MenuCategoryView, DomainError>> => {
      await lockTree(tx);
      const before = await tx.menuCategory.findUnique({ where: { id }, select: CATEGORY_SELECT });
      if (!before) return err(NOT_FOUND);
      const moved = input.parentId !== before.parentId;
      if (moved) {
        const placed = await checkPlacement(tx, id, input.parentId);
        if (placed) return err(placed);
      }

      const updated = await versionedUpdate(tx.menuCategory, {
        id,
        version: input.version,
        data: {
          name: input.name,
          parentId: input.parentId,
          ...(moved && { sortOrder: await nextSortOrder(tx, input.parentId) }),
        },
      });
      if (!updated.ok) return updated;

      const after = await tx.menuCategory.findUniqueOrThrow({
        where: { id },
        select: CATEGORY_SELECT,
      });
      await record(ctx, tx, "menu.category-updated", before, after);
      return signalled(ctx, ok(after), ({ id: changed }) => changed);
    });
  } catch (error) {
    if (isUniqueViolation(error, "MenuCategory_name_key")) return err(NAME_TAKEN);
    throw error;
  }
  return result;
}

/**
 * Puts one sibling group in the order of `ids`, in one transaction
 * (EPIC-02/D3). `ids` must be the whole group, each once. Two admins
 * reordering at once is harmless: the last order wins. Returns every
 * category, in menu order.
 */
export async function reorderCategories(
  ctx: Ctx,
  input: ReorderMenuCategories,
): Promise<Result<MenuCategoryView[], DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  if (!input.ids.every(isUuid)) return err(NOT_ONE_GROUP);

  const result = await withTx(
    ctx.db,
    async (tx): Promise<Result<{ parentId: string | null }, DomainError>> => {
      await lockTree(tx);
      const first = await tx.menuCategory.findUnique({
        where: { id: input.ids[0]! },
        select: { parentId: true, parent: { select: { name: true } } },
      });
      if (!first) return err(NOT_ONE_GROUP);
      const siblings = await tx.menuCategory.findMany({
        where: { parentId: first.parentId },
        select: { id: true },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }, { id: "asc" }],
      });
      const before = siblings.map(({ id }) => id);
      if (!isWholeSiblingGroup(input.ids, before)) return err(NOT_ONE_GROUP);

      for (const [sortOrder, id] of input.ids.entries()) {
        await tx.menuCategory.update({ where: { id }, data: { sortOrder } });
      }
      await ctx.audit.inTransaction(tx, {
        action: "menu.categories-reordered",
        target: {
          type: "menu-category",
          id: first.parentId,
          label: first.parent?.name ?? "Top level",
        },
        actor: { id: ctx.actor.id, label: ctx.actor.name },
        before: { order: before },
        after: { order: input.ids },
        request: ctx.request,
      });
      return signalled(
        ctx,
        ok({ parentId: first.parentId }),
        ({ parentId }) => parentId ?? input.ids[0]!,
      );
    },
  );
  if (!result.ok) return result;
  return ok(await listCategories(ctx));
}

/** Top-level categories in order, each followed by its own in order. */
function inMenuOrder(rows: CategoryRow[]): CategoryRow[] {
  const children = new Map<string, CategoryRow[]>();
  for (const row of rows) {
    if (row.parentId !== null) {
      children.set(row.parentId, [...(children.get(row.parentId) ?? []), row]);
    }
  }
  return rows
    .filter((row) => row.parentId === null)
    .flatMap((top) => [top, ...(children.get(top.id) ?? [])]);
}

/**
 * Makes moves wait for each other, so two admins cannot each nest one
 * category in the other at the same time and leave a tree two levels deep.
 */
async function lockTree(tx: Tx): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('menu-category-tree'))`;
}

/** The refusal for putting category `id` (or a new one) into `parentId`, or `null`. */
async function checkPlacement(
  tx: Tx,
  id: string | null,
  parentId: string | null,
): Promise<DomainError | null> {
  if (parentId === null) return null;
  const parent = await tx.menuCategory.findUnique({
    where: { id: parentId },
    select: { id: true, parentId: true },
  });
  if (!parent) return NO_SUCH_PARENT;
  const hasChildren = id !== null && (await tx.menuCategory.count({ where: { parentId: id } })) > 0;
  return nestingError({ id, hasChildren, parent });
}

async function nextSortOrder(tx: Tx, parentId: string | null): Promise<number> {
  const last = await tx.menuCategory.aggregate({
    where: { parentId },
    _max: { sortOrder: true },
  });
  return (last._max.sortOrder ?? -1) + 1;
}

/** The audit entry for one change, in the change's transaction (DEC-0027). */
function record(
  ctx: Ctx,
  tx: Tx,
  action: AuditAction,
  before: CategoryRow | null,
  after: CategoryRow,
): Promise<void> {
  return ctx.audit.inTransaction(tx, {
    action,
    target: { type: "menu-category", id: after.id, label: after.name },
    actor: { id: ctx.actor.id, label: ctx.actor.name },
    before: before && snapshot(before),
    after: snapshot(after),
    request: ctx.request,
  });
}

function snapshot({ name, parentId }: CategoryRow) {
  return { name, parentId };
}
