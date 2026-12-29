import type { AuditJson } from "@waldo/audit";
import type { PermissionKey } from "@waldo/capabilities";
import {
  fillStockMessage,
  lossPercentOf,
  STOCK_MESSAGES,
  type AuditAction,
  type FieldError,
  type StockConflictReason,
  type StockItemView,
  type StockUnit,
} from "@waldo/contracts";
import type { Tx } from "@waldo/db";
import type { Ctx, DomainError } from "../../context";
import { countNeeded, isLow } from "../domain/low-stock";
import { formatAmount } from "../domain/notice";
import { packsOf } from "../domain/packs";
import type { StockItemRow } from "../repositories/shared";

/**
 * What every stock use case shares (EPIC-09/D10, D14, D15, D17, D18). Each
 * lane's use cases are in a file of their own beside this one; the ledger
 * (`applyMovements`) is in `ledger.ts`.
 */

type Station = "bar" | "kitchen";

// ── Permissions (D10) ─────────────────────────────────────────────────────
// Each use case checks its own with `ctx.access.assert` before it reads, as
// the route already did (DEC-0017); the scoped two with the item's station
// once it is read. The `stock` flag refuses all six with `module-off`.

/** The stock list, one item and its history, in the item's station (D12, D14). */
export const VIEW_STOCK = "stock.item.view" satisfies PermissionKey;
/** Waste on the item's station's stock (D13). */
export const RECORD_WASTE = "stock.waste.record" satisfies PermissionKey;
/** A delivery (D13). Admin only. */
export const RECEIVE_STOCK = "stock.delivery.receive" satisfies PermissionKey;
/** A count (D13). Admin only. */
export const RECORD_COUNT = "stock.count.record" satisfies PermissionKey;
/** Add, edit, archive and restore (D12). Admin only. */
export const MANAGE_STOCK = "stock.item.manage" satisfies PermissionKey;
/** Read and save recipes (D9). Admin only. */
export const MANAGE_RECIPES = "stock.recipe.manage" satisfies PermissionKey;
/** Servings left is the menu's read (D4): the menu's permission. */
export const VIEW_MENU = "menu.item.view" satisfies PermissionKey;

/** The scopes of the two scoped permissions. */
export const STOCK_STATIONS = ["bar", "kitchen"] as const satisfies readonly Station[];

/**
 * Refuses someone who holds `permission` in no station before saying
 * whether the item exists, as `stationTicket` does (EPIC-03/D6); the use
 * case then asserts the item's own station.
 */
export function assertAnyStation(ctx: Ctx, permission: PermissionKey): void {
  if (STOCK_STATIONS.some((scope) => ctx.access.can(ctx.actor, permission, { scope }))) return;
  ctx.access.assert(ctx.actor, permission, { scope: "bar" });
}

/** The stations whose stock the actor may see with `permission`, in order. */
export function stationsFor(ctx: Ctx, permission: PermissionKey): Station[] {
  return STOCK_STATIONS.filter((scope) => ctx.access.can(ctx.actor, permission, { scope }));
}

// ── Tracking (D10) ────────────────────────────────────────────────────────

/**
 * Whether the venue tracks stock: the `stock` flag with no subject (D10),
 * so it never depends on who acts. The app passes `() => venueFlag("stock")`.
 */
export type StockTracking = () => Promise<boolean>;

/** A request's context with the venue's tracking, for the use cases that move stock. */
export type StockCtx = Ctx & { stockTracking: StockTracking };

// ── Refusals (D15) ────────────────────────────────────────────────────────

/** A `validation` refusal on one field. */
export function fieldRefusal(field: string, message: string): DomainError {
  return { code: "validation", message, fields: [{ field, messages: [message] }] };
}

/** A `validation` refusal on several fields, the first one's message as the answer's. */
export function fieldsRefusal(fields: FieldError[]): DomainError {
  return {
    code: "validation",
    message: fields[0]?.messages[0] ?? "Some fields are not valid",
    fields,
  };
}

/** An unknown stock item (D14). */
export const STOCK_ITEM_NOT_FOUND: DomainError = {
  code: "not_found",
  message: STOCK_MESSAGES.notFound,
};
/** An unknown serve (D9). */
export const SERVE_NOT_FOUND: DomainError = {
  code: "not_found",
  message: STOCK_MESSAGES.serveNotFound,
};
/** A cursor this item's history did not give (D14). */
export const BAD_CURSOR: DomainError = fieldRefusal("cursor", STOCK_MESSAGES.badCursor);

/** A `conflict` with `details.reason` and anything else the screen shows (D15). */
export function stockConflict(
  reason: StockConflictReason,
  message: string,
  details: Readonly<Record<string, unknown>> = {},
): DomainError {
  return { code: "conflict", message, details: { reason, ...details } };
}

/** A name in use (D12), with `details.archived`. */
export function nameTaken(name: string, archived: boolean): DomainError {
  return stockConflict(
    "name_taken",
    fillStockMessage(archived ? "nameTakenArchived" : "nameTaken", { name }),
    { archived },
  );
}

/** The station or unit changed while the item is in use (D12). */
export const IN_USE: DomainError = stockConflict("in_use", STOCK_MESSAGES.inUse);

/** Archive while a live serve's recipe uses the item (D12), with `details.serves`. */
export function inRecipes(
  message: string,
  serves: readonly { itemName: string; serveName: string }[],
): DomainError {
  return stockConflict("in_recipes", message, { serves });
}

/** A movement or edit on an archived item (D12). */
export const ARCHIVED: DomainError = stockConflict("archived", STOCK_MESSAGES.archived);

/** Packs on an item with no pack size (D13): `validation` on `in`. */
export function noPackSize(unit: StockUnit): DomainError {
  return fieldRefusal("in", fillStockMessage("noPackSize", { unit }));
}

/** A count that differs with no reason (D13). */
export const COUNT_REASON: DomainError = fieldRefusal("reason", STOCK_MESSAGES.countReason);

/** The count's item moved since it was read (D13), with `details.onHand`. */
export function movedSinceRead(onHand: number, unit: StockUnit): DomainError {
  return stockConflict(
    "moved_since_read",
    fillStockMessage("movedSinceRead", { onHand: formatAmount(onHand, unit) }),
    { onHand },
  );
}

/** A recipe on a retired serve (D9). */
export const SERVE_RETIRED: DomainError = stockConflict(
  "serve_retired",
  STOCK_MESSAGES.serveRetired,
);

// ── The item view (D14) ───────────────────────────────────────────────────

/** What the view adds to the row: the screen's day's figures (D11) and the recipes using it. */
export interface StockItemFacts {
  usedToday: number;
  wasteToday: number;
  recipeCount: number;
}

export const NO_FACTS: StockItemFacts = { usedToday: 0, wasteToday: 0, recipeCount: 0 };

export function toItemView(row: StockItemRow, facts: StockItemFacts = NO_FACTS): StockItemView {
  return {
    id: row.id,
    name: row.name,
    station: row.station,
    category: row.category,
    unit: row.unit,
    packSize: row.packSize,
    packLabel: row.packLabel,
    onHand: row.onHand,
    packs: packsOf(row.onHand, row.packSize),
    lowAt: row.lowAt,
    lossPercent: lossPercentOf(row.lossBp),
    low: isLow(row.onHand, row.lowAt),
    countNeeded: countNeeded(row.onHand),
    countedAt: row.countedAt?.toISOString() ?? null,
    usedToday: facts.usedToday,
    wasteToday: facts.wasteToday,
    recipeCount: facts.recipeCount,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    version: row.version,
  };
}

// ── Audit (D18) and signals (D17) ─────────────────────────────────────────

/** The audit entry for one change to a stock item, in its transaction (DEC-0027). */
export function recordStock(
  ctx: Ctx,
  tx: Tx,
  action: AuditAction,
  item: { id: string; name: string },
  before: AuditJson | null,
  after: AuditJson,
  reason?: string | null,
): Promise<void> {
  return ctx.audit.inTransaction(tx, {
    action,
    target: { type: "stock-item", id: item.id, label: item.name },
    actor: { id: ctx.actor.id, label: ctx.actor.name },
    before,
    after,
    ...(reason !== undefined && { reason }),
    request: ctx.request,
  });
}

/**
 * Signals `stock.changed` for the item on its station's topic (D17), and on
 * `floor` and `cashier` too when `ordering` (servings left changed, or a
 * recipe was saved). Call it inside the transaction, on the success path.
 */
export function stockChanged(
  ctx: Pick<Ctx, "events">,
  item: { id: string; station: Station },
  ordering = false,
): void {
  const event = { type: "stock.changed", id: item.id } as const;
  ctx.events.add(item.station, event);
  if (ordering) {
    ctx.events.add("floor", event);
    ctx.events.add("cashier", event);
  }
}
