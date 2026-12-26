import type { AuditJson } from "@waldo/audit";
import type { AuditAction, MenuItemView, MenuServeView } from "@waldo/contracts";
import type { Prisma, Tx } from "@waldo/db";
import type { Ctx, DomainError } from "../../context";

export const MANAGE = "menu.item.manage";

export const ITEM_NOT_FOUND: DomainError = { code: "not_found", message: "No such menu item" };

const SERVE_SELECT = {
  id: true,
  name: true,
  price: true,
  sortOrder: true,
  retiredAt: true,
  version: true,
} as const satisfies Prisma.MenuServeSelect;
export type ServeRow = Prisma.MenuServeGetPayload<{ select: typeof SERVE_SELECT }>;

/** Serves in menu order: `sortOrder`, then name. */
export const SERVE_ORDER: Prisma.MenuServeOrderByWithRelationInput[] = [
  { sortOrder: "asc" },
  { name: "asc" },
  { id: "asc" },
];

/** What is read for the admin item list: every serve, retired ones too. */
export const ITEM_SELECT = {
  id: true,
  categoryId: true,
  name: true,
  description: true,
  station: true,
  tags: true,
  sortOrder: true,
  soldOutReason: true,
  hiddenAt: true,
  version: true,
  serves: { select: SERVE_SELECT, orderBy: SERVE_ORDER },
} as const satisfies Prisma.MenuItemSelect;
export type ItemRow = Prisma.MenuItemGetPayload<{ select: typeof ITEM_SELECT }>;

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

/** The item as the admin list shows it, read in `tx`. */
export async function readItem(tx: Tx, id: string): Promise<ItemRow> {
  return tx.menuItem.findUniqueOrThrow({ where: { id }, select: ITEM_SELECT });
}

/**
 * Holds the item's row until commit, so changes to its serves (retiring the
 * last live one, reordering) wait for each other. `false` when there is no
 * such item.
 */
export async function lockItem(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "MenuItem" WHERE "id" = ${id}::uuid FOR UPDATE`;
  return rows.length === 1;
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
