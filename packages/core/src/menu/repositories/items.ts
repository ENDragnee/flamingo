import type { Station } from "@waldo/contracts";
import {
  conditionalUpdate,
  type Db,
  type Prisma,
  type RecordChanged,
  type Tx,
  versionedUpdate,
} from "@waldo/db";
import { newId, type Result } from "@waldo/shared";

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

/** An item's fields as the editor sets them; serves change through their own calls. */
export interface ItemFields {
  categoryId: string;
  name: string;
  station: Station;
  description: string | null;
  tags: string[];
}

/** Every item in category order, then by `sortOrder` and name inside each category. */
export function itemRows(db: Db | Tx): Promise<ItemRow[]> {
  return db.menuItem.findMany({
    select: ITEM_SELECT,
    orderBy: [
      { category: { sortOrder: "asc" } },
      { categoryId: "asc" },
      { sortOrder: "asc" },
      { name: "asc" },
      { id: "asc" },
    ],
  });
}

/** The item as the admin list shows it, or `null` when there is no such item. */
export function findItem(tx: Tx, id: string): Promise<ItemRow | null> {
  return tx.menuItem.findUnique({ where: { id }, select: ITEM_SELECT });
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

/** Stores a new item with its serves, in the order given. */
export async function insertItem(
  tx: Tx,
  id: string,
  fields: ItemFields,
  serves: readonly { name: string; price: number }[],
): Promise<void> {
  await tx.menuItem.create({
    data: {
      id,
      categoryId: fields.categoryId,
      name: fields.name,
      station: fields.station,
      description: fields.description,
      tags: fields.tags,
      serves: {
        create: serves.map(({ name, price }, sortOrder) => ({
          id: newId(),
          name,
          price,
          sortOrder,
        })),
      },
    },
  });
}

/** Saves an item's fields while it still has `version`, and bumps the version (DEC-0020). */
export function updateItemRow(
  tx: Tx,
  id: string,
  version: number,
  fields: ItemFields,
): Promise<Result<unknown, RecordChanged>> {
  return versionedUpdate(tx.menuItem, {
    id,
    version,
    data: {
      categoryId: fields.categoryId,
      name: fields.name,
      station: fields.station,
      description: fields.description,
      tags: fields.tags,
    },
  });
}

/** What setting an item sold out reads first: its station and why it is sold out now. */
export function findItemStock(tx: Tx, id: string) {
  return tx.menuItem.findUnique({
    where: { id },
    select: { id: true, name: true, station: true, soldOutReason: true },
  });
}

/** An item's id and name, or `null` when there is no such item. */
export function findItemName(tx: Tx, id: string): Promise<{ id: string; name: string } | null> {
  return tx.menuItem.findUnique({
    where: { id },
    select: { id: true, name: true },
  });
}

/**
 * Marks the item sold out by hand while it is available, or available again
 * while it is sold out by hand; `RECORD_CHANGED` when it is not in that state.
 */
export function setManualSoldOut(
  tx: Tx,
  id: string,
  soldOut: boolean,
): Promise<Result<unknown, RecordChanged>> {
  return conditionalUpdate(tx.menuItem, {
    where: soldOut ? { id, soldOutReason: null } : { id, soldOutReason: "manual" },
    data: { soldOutReason: soldOut ? "manual" : null },
  });
}

/**
 * Hides the item at `at` while it is shown, or shows it (`at: null`) while it
 * is hidden; `RECORD_CHANGED` when it is not in that state.
 */
export function setHiddenAt(
  tx: Tx,
  id: string,
  at: Date | null,
): Promise<Result<unknown, RecordChanged>> {
  return conditionalUpdate(tx.menuItem, {
    where: at !== null ? { id, hiddenAt: null } : { id, hiddenAt: { not: null } },
    data: { hiddenAt: at },
  });
}

/** Deletes the item with its serves; the database refuses one on a bill. */
export async function deleteItemRow(tx: Tx, id: string): Promise<void> {
  await tx.menuItem.delete({ where: { id } });
}
