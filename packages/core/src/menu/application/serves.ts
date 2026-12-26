import type {
  MenuItemView,
  MenuServeInput,
  ReorderMenuServes,
  UpdateMenuServe,
} from "@waldo/contracts";
import { conditionalUpdate, versionedUpdate, withTx, type Tx } from "@waldo/db";
import { err, isUuid, newId, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { isUniqueViolation } from "./db-errors";
import {
  ITEM_NOT_FOUND,
  lockItem,
  MANAGE,
  readItem,
  recordItem,
  SERVE_ORDER,
  toItemView,
} from "./item-view";
import { signalled } from "./signals";

const SERVE_NOT_FOUND: DomainError = { code: "not_found", message: "No such serve" };
const SERVE_RETIRED: DomainError = {
  code: "conflict",
  message: "This serve was retired and can no longer be changed",
};
const LAST_SERVE: DomainError = {
  code: "conflict",
  message: "An item needs at least one serve. Hide the item from the menu instead",
};
const NAME_TAKEN: DomainError = {
  code: "conflict",
  message: "This item already has a serve with this name",
  fields: [{ field: "name", messages: ["This item already has a serve with this name"] }],
};
const NOT_ALL_SERVES: DomainError = {
  code: "validation",
  message: "Give every live serve of the item, each once",
  fields: [{ field: "ids", messages: ["Give every live serve of the item, each once"] }],
};

/** Adds a serve at the end of the item's serves: "Double 80 ml" at 480 ETB. */
export async function addServe(
  ctx: Ctx,
  itemId: string,
  input: MenuServeInput,
): Promise<Result<MenuItemView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  if (!isUuid(itemId)) return err(ITEM_NOT_FOUND);

  return serveWrite(ctx, async (tx) => {
    if (!(await lockItem(tx, itemId))) return err(ITEM_NOT_FOUND);
    const last = await tx.menuServe.aggregate({ where: { itemId }, _max: { sortOrder: true } });
    await tx.menuServe.create({
      data: {
        id: newId(),
        itemId,
        name: input.name,
        price: input.price,
        sortOrder: (last._max.sortOrder ?? -1) + 1,
      },
    });
    const item = await readItem(tx, itemId);
    await recordItem(ctx, tx, "menu.serve-added", item, null, {
      serve: input.name,
      price: input.price,
    });
    return ok(toItemView(item));
  });
}

/**
 * Renames a serve or changes its price, with the version check
 * (DEC-0020). A price change is audited as `menu.price-changed` with the old
 * and new price (EPIC-02/D2); bills already sent keep the price they copied.
 */
export async function updateServe(
  ctx: Ctx,
  itemId: string,
  serveId: string,
  input: UpdateMenuServe,
): Promise<Result<MenuItemView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  if (!isUuid(itemId) || !isUuid(serveId)) return err(SERVE_NOT_FOUND);

  return serveWrite(ctx, async (tx) => {
    const before = await tx.menuServe.findFirst({ where: { id: serveId, itemId } });
    if (!before) return err(SERVE_NOT_FOUND);
    if (before.retiredAt !== null) return err(SERVE_RETIRED);

    const updated = await versionedUpdate(tx.menuServe, {
      id: serveId,
      version: input.version,
      data: { name: input.name, price: input.price },
    });
    if (!updated.ok) return updated;

    const item = await readItem(tx, itemId);
    if (before.price !== input.price) {
      await recordItem(
        ctx,
        tx,
        "menu.price-changed",
        item,
        { serve: before.name, price: before.price },
        { serve: input.name, price: input.price },
      );
    } else if (before.name !== input.name) {
      await recordItem(
        ctx,
        tx,
        "menu.serve-renamed",
        item,
        { serve: before.name },
        { serve: input.name },
      );
    }
    return ok(toItemView(item));
  });
}

/** Puts the item's live serves in the order of `ids`: every live serve, each once. */
export async function reorderServes(
  ctx: Ctx,
  itemId: string,
  input: ReorderMenuServes,
): Promise<Result<MenuItemView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  if (!isUuid(itemId)) return err(ITEM_NOT_FOUND);
  if (!input.ids.every(isUuid)) return err(NOT_ALL_SERVES);

  return serveWrite(ctx, async (tx) => {
    if (!(await lockItem(tx, itemId))) return err(ITEM_NOT_FOUND);
    const live = await liveServes(tx, itemId);
    const ids = new Set(live.map(({ id }) => id));
    if (input.ids.length !== ids.size || !input.ids.every((id) => ids.has(id))) {
      return err(NOT_ALL_SERVES);
    }
    for (const [sortOrder, id] of input.ids.entries()) {
      await tx.menuServe.update({ where: { id }, data: { sortOrder } });
    }
    const item = await readItem(tx, itemId);
    const nameOf = new Map(live.map(({ id, name }) => [id, name]));
    await recordItem(
      ctx,
      tx,
      "menu.serves-reordered",
      item,
      { order: live.map(({ name }) => name) },
      { order: input.ids.map((id) => nameOf.get(id)!) },
    );
    return ok(toItemView(item));
  });
}

/**
 * Retires a serve: it stays on past bills but can no longer be ordered
 * (EPIC-02/D2). Serves are never deleted. The item's last live serve cannot
 * be retired; the item is hidden instead.
 */
export async function retireServe(
  ctx: Ctx,
  itemId: string,
  serveId: string,
): Promise<Result<MenuItemView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  if (!isUuid(itemId) || !isUuid(serveId)) return err(SERVE_NOT_FOUND);

  return serveWrite(ctx, async (tx) => {
    // Two retires of an item's last two serves wait for each other here.
    if (!(await lockItem(tx, itemId))) return err(SERVE_NOT_FOUND);
    const serve = await tx.menuServe.findFirst({ where: { id: serveId, itemId } });
    if (!serve) return err(SERVE_NOT_FOUND);
    if (serve.retiredAt === null && (await liveServes(tx, itemId)).length === 1) {
      return err(LAST_SERVE);
    }

    const retired = await conditionalUpdate(tx.menuServe, {
      where: { id: serveId, retiredAt: null },
      data: { retiredAt: ctx.clock.now(), version: { increment: 1 } },
    });
    if (!retired.ok) return retired;

    const item = await readItem(tx, itemId);
    await recordItem(
      ctx,
      tx,
      "menu.serve-retired",
      item,
      { serve: serve.name, retired: false },
      { serve: serve.name, retired: true },
    );
    return ok(toItemView(item));
  });
}

/** Runs a serve change in one transaction, maps a taken name, and signals the item. */
async function serveWrite(
  ctx: Ctx,
  write: (tx: Tx) => Promise<Result<MenuItemView, DomainError>>,
): Promise<Result<MenuItemView, DomainError>> {
  let result: Result<MenuItemView, DomainError>;
  try {
    result = await withTx(ctx.db, async (tx) => signalled(ctx, await write(tx), ({ id }) => id));
  } catch (error) {
    if (isUniqueViolation(error, "MenuServe_itemId_name_key")) return err(NAME_TAKEN);
    throw error;
  }
  return result;
}

function liveServes(tx: Tx, itemId: string) {
  return tx.menuServe.findMany({
    where: { itemId, retiredAt: null },
    select: { id: true, name: true },
    orderBy: SERVE_ORDER,
  });
}
