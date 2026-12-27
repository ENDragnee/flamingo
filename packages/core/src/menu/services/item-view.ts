import type { AuditJson } from "@waldo/audit";
import type { AuditAction, MenuItemView, MenuServeView } from "@waldo/contracts";
import type { Tx } from "@waldo/db";
import type { Ctx, DomainError } from "../../context";
import type { ItemRow, ServeRow } from "../repositories/items";

export const MANAGE = "menu.item.manage";

export const ITEM_NOT_FOUND: DomainError = { code: "not_found", message: "No such menu item" };

export function toItemView(row: ItemRow): MenuItemView {
  return {
    id: row.id,
    categoryId: row.categoryId,
    name: row.name,
    description: row.description,
    station: row.station,
    tags: row.tags,
    sortOrder: row.sortOrder,
    soldOutReason: row.soldOutReason,
    hiddenAt: row.hiddenAt?.toISOString() ?? null,
    serves: row.serves.map(toServeView),
    version: row.version,
  };
}

export function toServeView(row: ServeRow): MenuServeView {
  return {
    id: row.id,
    name: row.name,
    price: row.price,
    sortOrder: row.sortOrder,
    retiredAt: row.retiredAt?.toISOString() ?? null,
    version: row.version,
  };
}

/** The audit entry for one change to an item or its serves, in its transaction (DEC-0027). */
export function recordItem(
  ctx: Ctx,
  tx: Tx,
  action: AuditAction,
  item: { id: string; name: string },
  before: AuditJson | null,
  after: AuditJson,
): Promise<void> {
  return ctx.audit.inTransaction(tx, {
    action,
    target: { type: "menu-item", id: item.id, label: item.name },
    actor: { id: ctx.actor.id, label: ctx.actor.name },
    before,
    after,
    request: ctx.request,
  });
}

/** What the audit log keeps of an item: its fields and its serves' names and prices. */
export function itemSnapshot(row: ItemRow) {
  return {
    name: row.name,
    categoryId: row.categoryId,
    station: row.station,
    description: row.description,
    tags: row.tags,
    serves: row.serves.map(({ name, price, retiredAt }) => ({
      name,
      price,
      retired: retiredAt !== null,
    })),
  };
}
