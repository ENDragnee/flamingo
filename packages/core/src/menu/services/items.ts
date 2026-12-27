import type { CreateMenuItem, MenuItemView, UpdateMenuItem } from "@waldo/contracts";
import { err, isUuid, newId, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { withTx } from "../../transaction";
import { categoryExists } from "../repositories/categories";
import { isUniqueViolation } from "../repositories/db-errors";
import { findItem, insertItem, itemRows, readItem, updateItemRow } from "../repositories/items";
import { ITEM_NOT_FOUND, itemSnapshot, MANAGE, recordItem, toItemView } from "./item-view";
import { signalled } from "./signals";

/** The serve an item created with only a price gets (EPIC-02/D2). Screens hide the name when it is the only serve. */
export const REGULAR_SERVE = "Regular";

const NO_SUCH_CATEGORY: DomainError = {
  code: "validation",
  message: "Some fields are not valid",
  fields: [{ field: "categoryId", messages: ["No such category"] }],
};
const NAME_TAKEN: DomainError = {
  code: "conflict",
  message: "This category already has an item with this name",
  fields: [{ field: "name", messages: ["This category already has an item with this name"] }],
};

/**
 * Every item, hidden and sold out ones too, with every serve, retired ones
 * too: the admin menu list. In category order, then by `sortOrder` and name
 * inside each category (EPIC-02/D3).
 */
export async function listItems(ctx: Ctx): Promise<MenuItemView[]> {
  ctx.access.assert(ctx.actor, MANAGE);
  const rows = await itemRows(ctx.db);
  return rows.map(toItemView);
}

/**
 * Adds an item with its serves. Given only a price, the item gets one serve
 * named "Regular" (EPIC-02/D2). Refuses a category that does not exist and
 * a name the category already has.
 */
export async function addItem(
  ctx: Ctx,
  input: CreateMenuItem,
): Promise<Result<MenuItemView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  if (!isUuid(input.categoryId)) return err(NO_SUCH_CATEGORY);
  const serves = input.serves ?? [{ name: REGULAR_SERVE, price: input.price! }];

  let result: Result<MenuItemView, DomainError>;
  try {
    result = await withTx(ctx.db, async (tx): Promise<Result<MenuItemView, DomainError>> => {
      if (!(await categoryExists(tx, input.categoryId))) return err(NO_SUCH_CATEGORY);
      const id = newId();
      await insertItem(
        tx,
        id,
        {
          categoryId: input.categoryId,
          name: input.name,
          station: input.station,
          description: input.description || null,
          tags: input.tags,
        },
        serves,
      );
      const created = await readItem(tx, id);
      await recordItem(ctx, tx, "menu.item-created", created, null, itemSnapshot(created));
      return signalled(ctx, ok(toItemView(created)), ({ id }) => id);
    });
  } catch (error) {
    if (isUniqueViolation(error, "MenuItem_categoryId_name_key")) return err(NAME_TAKEN);
    throw error;
  }
  return result;
}

/**
 * Edits an item's name, category, station, description and tags. Serves and
 * prices change through their own calls. Refused with `record_changed` when
 * the item changed since the editor loaded `version` (DEC-0020).
 */
export async function updateItem(
  ctx: Ctx,
  id: string,
  input: UpdateMenuItem,
): Promise<Result<MenuItemView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  if (!isUuid(id)) return err(ITEM_NOT_FOUND);
  if (!isUuid(input.categoryId)) return err(NO_SUCH_CATEGORY);

  let result: Result<MenuItemView, DomainError>;
  try {
    result = await withTx(ctx.db, async (tx): Promise<Result<MenuItemView, DomainError>> => {
      const before = await findItem(tx, id);
      if (!before) return err(ITEM_NOT_FOUND);
      if (!(await categoryExists(tx, input.categoryId))) return err(NO_SUCH_CATEGORY);

      const updated = await updateItemRow(tx, id, input.version, {
        categoryId: input.categoryId,
        name: input.name,
        station: input.station,
        description: input.description || null,
        tags: input.tags,
      });
      if (!updated.ok) return updated;

      const after = await readItem(tx, id);
      await recordItem(
        ctx,
        tx,
        "menu.item-updated",
        after,
        itemSnapshot(before),
        itemSnapshot(after),
      );
      return signalled(ctx, ok(toItemView(after)), ({ id: changed }) => changed);
    });
  } catch (error) {
    if (isUniqueViolation(error, "MenuItem_categoryId_name_key")) return err(NAME_TAKEN);
    throw error;
  }
  return result;
}
