import type { MenuItemView, SetMenuItemHidden, SetMenuItemSoldOut } from "@waldo/contracts";
import { conditionalUpdate, withTx } from "@waldo/db";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { isForeignKeyViolation } from "./db-errors";
import {
  ITEM_NOT_FOUND,
  ITEM_SELECT,
  itemSnapshot,
  MANAGE,
  readItem,
  recordItem,
  toItemView,
} from "./item-view";
import { signalled } from "./signals";

const MARK_SOLD_OUT = "menu.item.mark-sold-out";

const OUT_OF_STOCK: DomainError = {
  code: "conflict",
  message: "This item is sold out because its stock ran out; it comes back when stock is added",
};
const ON_A_BILL: DomainError = {
  code: "conflict",
  message: "This item is on a past bill, so it cannot be deleted. Hide it from the menu instead",
  details: { offer: "hide" },
};

/**
 * Marks an item sold out (`manual`) or available again (EPIC-02/D4). The
 * caller needs `menu.item.mark-sold-out` in the scope of the item's
 * station: a bartender may change bar items only, kitchen staff kitchen
 * items, cashier and admin both. A sold-out item stays listed but cannot
 * be added. `out_of_stock` belongs to stock and is never set or cleared
 * here. A second identical request gets `record_changed`.
 */
export async function setSoldOut(
  ctx: Ctx,
  id: string,
  input: SetMenuItemSoldOut,
): Promise<Result<MenuItemView, DomainError>> {
  // Refuse someone who may mark nothing before saying whether the item exists.
  if (!["bar", "kitchen"].some((scope) => ctx.access.can(ctx.actor, MARK_SOLD_OUT, { scope }))) {
    ctx.access.assert(ctx.actor, MARK_SOLD_OUT, { scope: "bar" });
  }
  if (!isUuid(id)) return err(ITEM_NOT_FOUND);

  const result = await withTx(ctx.db, async (tx): Promise<Result<MenuItemView, DomainError>> => {
    const before = await tx.menuItem.findUnique({
      where: { id },
      select: { id: true, name: true, station: true, soldOutReason: true },
    });
    if (!before) return err(ITEM_NOT_FOUND);
    ctx.access.assert(ctx.actor, MARK_SOLD_OUT, { scope: before.station });
    if (before.soldOutReason === "out_of_stock") return err(OUT_OF_STOCK);

    const changed = await conditionalUpdate(tx.menuItem, {
      where: input.soldOut ? { id, soldOutReason: null } : { id, soldOutReason: "manual" },
      data: { soldOutReason: input.soldOut ? "manual" : null },
    });
    if (!changed.ok) return changed;

    await recordItem(
      ctx,
      tx,
      input.soldOut ? "menu.sold-out" : "menu.available",
      before,
      { soldOut: !input.soldOut },
      { soldOut: input.soldOut },
    );
    return ok(toItemView(await readItem(tx, id)));
  });
  return signalled(ctx, result, ({ id: changed }) => changed);
}

/**
 * Hides an item from every menu, or shows it again (EPIC-02/D4). It stays in
 * the admin list and on past bills. A second identical request gets
 * `record_changed`.
 */
export async function setHidden(
  ctx: Ctx,
  id: string,
  input: SetMenuItemHidden,
): Promise<Result<MenuItemView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  if (!isUuid(id)) return err(ITEM_NOT_FOUND);

  const result = await withTx(ctx.db, async (tx): Promise<Result<MenuItemView, DomainError>> => {
    const before = await tx.menuItem.findUnique({
      where: { id },
      select: { id: true, name: true },
    });
    if (!before) return err(ITEM_NOT_FOUND);

    const changed = await conditionalUpdate(tx.menuItem, {
      where: input.hidden ? { id, hiddenAt: null } : { id, hiddenAt: { not: null } },
      data: { hiddenAt: input.hidden ? ctx.clock.now() : null },
    });
    if (!changed.ok) return changed;

    await recordItem(
      ctx,
      tx,
      input.hidden ? "menu.item-hidden" : "menu.item-shown",
      before,
      { hidden: !input.hidden },
      { hidden: input.hidden },
    );
    return ok(toItemView(await readItem(tx, id)));
  });
  return signalled(ctx, result, ({ id: changed }) => changed);
}

/**
 * Deletes an item that was never on a bill, with its serves. An item on a
 * bill is held by `RoundItem`'s foreign key (`Restrict`), so the delete
 * fails and the refusal offers "Hide from menu" (EPIC-02/D4). There is no
 * separate check first that a round being sent could race.
 */
export async function deleteItem(ctx: Ctx, id: string): Promise<Result<MenuItemView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  if (!isUuid(id)) return err(ITEM_NOT_FOUND);

  let result: Result<MenuItemView, DomainError>;
  try {
    result = await withTx(ctx.db, async (tx): Promise<Result<MenuItemView, DomainError>> => {
      const before = await tx.menuItem.findUnique({ where: { id }, select: ITEM_SELECT });
      if (!before) return err(ITEM_NOT_FOUND);
      await tx.menuItem.delete({ where: { id } });
      await recordItem(ctx, tx, "menu.item-deleted", before, itemSnapshot(before), {
        deleted: true,
      });
      return ok(toItemView(before));
    });
  } catch (error) {
    if (isForeignKeyViolation(error, "RoundItem_")) return err(ON_A_BILL);
    throw error;
  }
  return signalled(ctx, result, ({ id: deleted }) => deleted);
}
