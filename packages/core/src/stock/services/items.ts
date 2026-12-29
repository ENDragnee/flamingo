import type {
  CreateStockItem,
  StockItemList,
  StockItemListQuery,
  StockItemVersion,
  StockItemView,
  UpdateStockItem,
} from "@waldo/contracts";
import type { Db, Tx } from "@waldo/db";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { RECORD_CHANGED, withTx } from "../../transaction";
import {
  changedFields,
  changesStationOrUnit,
  inRecipesMessage,
  type StockItemFields,
} from "../domain/item";
import { dayUse, screenDay } from "../repositories/day";
import {
  insertStockItem,
  isInUse,
  isNameTaken,
  liveRecipeServes,
  stockItemNamed,
  stockItemRows,
  updateStockItemRow,
} from "../repositories/items";
import { findStockItem, lockItems, recipeCounts, type StockItemRow } from "../repositories/shared";
import {
  ARCHIVED,
  assertAnyStation,
  IN_USE,
  inRecipes,
  MANAGE_STOCK,
  nameTaken,
  recordStock,
  STOCK_ITEM_NOT_FOUND,
  stationsFor,
  stockChanged,
  toItemView,
  VIEW_STOCK,
  type StockItemFacts,
} from "./shared";

/**
 * Stock items (FEATURE-0902; EPIC-09/D12, D14): the list and one item, in
 * the stations the caller may see, and admin's add, edit, archive and
 * restore. A stock item is never deleted, so its history never loses a
 * row. Every write is audited (D18) and signals `stock.changed` on the
 * item's station (D17).
 */

// ── Reading (D11, D14) ────────────────────────────────────────────────────

/**
 * The stock of `query.station`, or of every station the caller may view
 * (D14): 403 `out-of-scope` for a station they may not. Low items first,
 * then by category (none last), then name. With the screen's day (D11) and
 * how many listed items were never counted (D22). Not paged.
 */
export async function listStockItems(
  ctx: Ctx,
  query: StockItemListQuery,
): Promise<Result<StockItemList, DomainError>> {
  assertAnyStation(ctx, VIEW_STOCK);
  if (query.station) ctx.access.assert(ctx.actor, VIEW_STOCK, { scope: query.station });
  const stations = query.station ? [query.station] : stationsFor(ctx, VIEW_STOCK);

  const rows = await stockItemRows(ctx.db, {
    stations,
    archived: query.archived,
  });
  const { day, facts } = await factsOf(ctx.db, rows);
  const items = rows.map((row) => toItemView(row, facts(row.id))).sort(inListOrder);
  return ok({
    day: day && { businessDate: day.businessDate, open: day.open },
    neverCounted: items.filter((item) => item.countedAt === null).length,
    items,
  });
}

/** One item, archived or not, in its station (D14); `not_found` for an unknown id. */
export async function getStockItem(
  ctx: Ctx,
  id: string,
): Promise<Result<StockItemView, DomainError>> {
  assertAnyStation(ctx, VIEW_STOCK);
  if (!isUuid(id)) return err(STOCK_ITEM_NOT_FOUND);
  const row = await findStockItem(ctx.db, id);
  if (!row) return err(STOCK_ITEM_NOT_FOUND);
  ctx.access.assert(ctx.actor, VIEW_STOCK, { scope: row.station });
  return ok(await viewOf(ctx.db, row));
}

// ── Writing (D12) ─────────────────────────────────────────────────────────

/**
 * Adds an item with nothing on hand and no count (spec "Add a spirit").
 * A name in use, archived items included, is `name_taken` with
 * `details.archived` (spec "Duplicate name", "Duplicate of an archived
 * item").
 */
export async function createStockItem(
  ctx: Ctx,
  input: CreateStockItem,
): Promise<Result<StockItemView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_STOCK);
  const fields: StockItemFields = {
    name: input.name,
    station: input.station,
    category: input.category,
    unit: input.unit,
    packSize: input.packSize,
    packLabel: input.packLabel,
    lowAt: input.lowAt,
    lossBp: input.lossBp,
  };
  try {
    const row = await withTx(ctx.db, async (tx) => {
      const created = await insertStockItem(tx, fields);
      await recordStock(ctx, tx, "stock.item-created", created, null, {
        ...fields,
      });
      stockChanged(ctx, created);
      return created;
    });
    return ok(toItemView(row));
  } catch (error) {
    if (isNameTaken(error)) return err(await nameTakenBy(ctx.db, input.name));
    throw error;
  }
}

/**
 * Edits the fields sent, while the item still has `version` (DEC-0020).
 * The station and unit cannot change once the item has a movement or a
 * recipe (`in_use`, spec "Station change once in use"); an archived item
 * is not edited (`archived`). The audit entry has only the fields that
 * changed, a loss as `lossBp` both ways (spec "Loss change audited"). An
 * edit that changes nothing writes nothing and keeps the version.
 */
export async function updateStockItem(
  ctx: Ctx,
  id: string,
  input: UpdateStockItem,
): Promise<Result<StockItemView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_STOCK);
  if (!isUuid(id)) return err(STOCK_ITEM_NOT_FOUND);
  const { version, ...change } = input;
  try {
    return await withTx(ctx.db, async (tx): Promise<Result<StockItemView, DomainError>> => {
      const [before] = await lockItems(tx, [id]);
      if (!before) return err(STOCK_ITEM_NOT_FOUND);
      if (before.version !== version) return err(RECORD_CHANGED);
      if (before.archivedAt) return err(ARCHIVED);
      if (changesStationOrUnit(before, change) && (await isInUse(tx, id))) return err(IN_USE);

      const diff = changedFields(before, change);
      if (Object.keys(diff.after).length === 0) return ok(await viewOf(tx, before));
      const saved = await updateStockItemRow(tx, id, version, diff.after);
      if (!saved.ok) return saved;

      const after = (await findStockItem(tx, id))!;
      await recordStock(
        ctx,
        tx,
        "stock.item-changed",
        after,
        { ...diff.before },
        { ...diff.after },
      );
      stockChanged(ctx, after);
      if (after.station !== before.station) stockChanged(ctx, before);
      return ok(await viewOf(tx, after));
    });
  } catch (error) {
    if (isNameTaken(error) && change.name !== undefined) {
      return err(await nameTakenBy(ctx.db, change.name));
    }
    throw error;
  }
}

/**
 * Archives the item, while it still has `version`: it leaves the lists,
 * takes no movement and joins no recipe; its movements stay (spec "Archive
 * a discontinued spirit"). Refused while a live serve's recipe uses it,
 * with `details.serves` (spec "Archive an item still in a recipe"); a
 * retired serve's recipe does not count. An archived item answers as it
 * is.
 */
export function archiveStockItem(
  ctx: Ctx,
  id: string,
  input: StockItemVersion,
): Promise<Result<StockItemView, DomainError>> {
  return setArchived(ctx, id, input.version, true);
}

/** Restores an archived item, with what it had on hand (spec "Restore an archived item"). */
export function restoreStockItem(
  ctx: Ctx,
  id: string,
  input: StockItemVersion,
): Promise<Result<StockItemView, DomainError>> {
  return setArchived(ctx, id, input.version, false);
}

/**
 * Archive and restore. The item is locked `FOR UPDATE`, as a recipe save
 * locks its components, so an archive and a save that would add the item
 * to a recipe queue: whichever runs second sees the other's change.
 */
async function setArchived(
  ctx: Ctx,
  id: string,
  version: number,
  archive: boolean,
): Promise<Result<StockItemView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_STOCK);
  if (!isUuid(id)) return err(STOCK_ITEM_NOT_FOUND);
  return withTx(ctx.db, async (tx): Promise<Result<StockItemView, DomainError>> => {
    const [before] = await lockItems(tx, [id]);
    if (!before) return err(STOCK_ITEM_NOT_FOUND);
    if (before.version !== version) return err(RECORD_CHANGED);
    if ((before.archivedAt !== null) === archive) return ok(await viewOf(tx, before));
    if (archive) {
      const serves = await liveRecipeServes(tx, id);
      if (serves.length > 0) return err(inRecipes(inRecipesMessage(serves), serves));
    }

    const archivedAt = archive ? ctx.clock.now() : null;
    const saved = await updateStockItemRow(tx, id, version, { archivedAt });
    if (!saved.ok) return saved;
    const after = (await findStockItem(tx, id))!;
    await recordStock(
      ctx,
      tx,
      archive ? "stock.item-archived" : "stock.item-restored",
      after,
      { archivedAt: before.archivedAt?.toISOString() ?? null },
      { archivedAt: after.archivedAt?.toISOString() ?? null },
    );
    stockChanged(ctx, after);
    return ok(await viewOf(tx, after));
  });
}

// ── Helpers ───────────────────────────────────────────────────────────────

/** `name_taken`, with the name as the holder spells it and whether it is archived. */
async function nameTakenBy(db: Db, name: string): Promise<DomainError> {
  const holder = await stockItemNamed(db, name);
  return nameTaken(holder?.name ?? name, holder?.archivedAt != null);
}

/** One item's view, with the screen's day's figures and its recipes (D11, D14). */
async function viewOf(db: Db | Tx, row: StockItemRow): Promise<StockItemView> {
  const { facts } = await factsOf(db, [row]);
  return toItemView(row, facts(row.id));
}

/** The screen's day (D11), and each item's used and waste of it and live recipes (D14). */
async function factsOf(db: Db | Tx, rows: readonly StockItemRow[]) {
  const ids = rows.map((row) => row.id);
  const day = await screenDay(db);
  const [use, recipes] = await Promise.all([
    day && ids.length > 0 ? dayUse(db, day.id, ids) : new Map<string, never>(),
    recipeCounts(db, ids),
  ]);
  return {
    day,
    facts: (id: string): StockItemFacts => ({
      usedToday: use.get(id)?.usedToday ?? 0,
      wasteToday: use.get(id)?.wasteToday ?? 0,
      recipeCount: recipes.get(id) ?? 0,
    }),
  };
}

const collator = new Intl.Collator("en", {
  sensitivity: "base",
  numeric: true,
});

/** D14's order: low items first, then by category (none last), then name. */
function inListOrder(a: StockItemView, b: StockItemView): number {
  if (a.low !== b.low) return a.low ? -1 : 1;
  if (a.category !== b.category) {
    if (a.category === null) return 1;
    if (b.category === null) return -1;
    const byCategory = collator.compare(a.category, b.category);
    if (byCategory !== 0) return byCategory;
  }
  return collator.compare(a.name, b.name) || a.id.localeCompare(b.id);
}
