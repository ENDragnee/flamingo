import {
  conditionalUpdate,
  type MenuServe,
  type RecordChanged,
  type Tx,
  versionedUpdate,
} from "@waldo/db";
import { newId, type Result } from "@waldo/shared";
import { SERVE_ORDER } from "./items";

/** Adds a serve after the item's last one. */
export async function insertServe(
  tx: Tx,
  itemId: string,
  serve: { name: string; price: number },
): Promise<void> {
  const last = await tx.menuServe.aggregate({ where: { itemId }, _max: { sortOrder: true } });
  await tx.menuServe.create({
    data: {
      id: newId(),
      itemId,
      name: serve.name,
      price: serve.price,
      sortOrder: (last._max.sortOrder ?? -1) + 1,
    },
  });
}

/** The item's serve `id`, retired or not, or `null` when the item has no such serve. */
export function findServe(tx: Tx, itemId: string, id: string): Promise<MenuServe | null> {
  return tx.menuServe.findFirst({ where: { id, itemId } });
}

/** Renames a serve or changes its price while it still has `version`, and bumps the version (DEC-0020). */
export function updateServeRow(
  tx: Tx,
  id: string,
  version: number,
  serve: { name: string; price: number },
): Promise<Result<unknown, RecordChanged>> {
  return versionedUpdate(tx.menuServe, {
    id,
    version,
    data: { name: serve.name, price: serve.price },
  });
}

/** The item's live serves, in menu order. */
export function liveServes(tx: Tx, itemId: string): Promise<{ id: string; name: string }[]> {
  return tx.menuServe.findMany({
    where: { itemId, retiredAt: null },
    select: { id: true, name: true },
    orderBy: SERVE_ORDER,
  });
}

export async function setServeSortOrder(tx: Tx, id: string, sortOrder: number): Promise<void> {
  await tx.menuServe.update({ where: { id }, data: { sortOrder } });
}

/** Retires a live serve at `at` and bumps its version; `RECORD_CHANGED` when it is retired already. */
export function retireServeRow(
  tx: Tx,
  id: string,
  at: Date,
): Promise<Result<unknown, RecordChanged>> {
  return conditionalUpdate(tx.menuServe, {
    where: { id, retiredAt: null },
    data: { retiredAt: at, version: { increment: 1 } },
  });
}
