import type { AuditRequest } from "@waldo/audit";
import type { Tx } from "@waldo/db";
import { isUuid, type Result } from "@waldo/shared";
import type { Ctx } from "../../context";
import type { RecordChanged } from "@waldo/db";
import { afterCommit } from "../repositories/commit";
import {
  bumpServeRow,
  lockMenuItems,
  lockServe,
  setStockReason,
  type RecipeServeRow,
} from "../repositories/stock";
import { MENU_TOPICS } from "./signals";

/**
 * What `stock` may use of `menu` (EPIC-09/D5, D9), inside `stock`'s own
 * transaction. `menu` stays the one writer of `MenuItem.soldOutReason` and
 * of a serve's version.
 */

/** The audit entry's actor label of the automatic sold out (EPIC-09/D18). */
export const STOCK_ACTOR_LABEL = "Stock";

/**
 * The context `setStockSoldOut` needs: no actor, so the `stock-sync` job
 * can use it (EPIC-09/D19). A request's `Ctx` is one.
 */
export type StockSoldOutCtx = Pick<Ctx, "events" | "cache" | "audit"> & {
  request?: AuditRequest;
};

/** One item to sell out for stock or make available again. */
export interface StockSoldOutChange {
  itemId: string;
  soldOut: boolean;
  /** The audit entry's reason: "Stock ran out: Campari", "Stock tracking switched off". */
  reason: string;
  /** What worked it out (D18's `metadata.cause`). */
  cause: "movement" | "recipe" | "sync";
}

/**
 * Sells items out for stock, or makes them available again (EPIC-09/D5):
 * the one place `out_of_stock` is set and cleared. Locks the items in `id`
 * order, then for each makes the conditional update (no reason →
 * `out_of_stock`, or `out_of_stock` → none), so a `manual` reason is never
 * touched and staff always win. For each row it changed it writes
 * `menu.sold-out` or `menu.available` with no actor and `actorLabel`
 * "Stock" (D18) and signals `menu.changed` on `MENU_TOPICS`; once anything
 * changed, the menu cache is cleared after the transaction commits, never
 * after a rollback. Answers the ids it changed.
 */
export async function setStockSoldOut(
  ctx: StockSoldOutCtx,
  tx: Tx,
  changes: readonly StockSoldOutChange[],
): Promise<string[]> {
  const wanted = new Map(changes.filter((c) => isUuid(c.itemId)).map((c) => [c.itemId, c]));
  const items = await lockMenuItems(tx, [...wanted.keys()]);
  const changed: string[] = [];
  for (const item of items) {
    const change = wanted.get(item.id)!;
    if (item.soldOutReason === "manual") continue;
    const updated = await setStockReason(tx, item.id, change.soldOut);
    if (!updated.ok) continue;
    changed.push(item.id);
    await ctx.audit.inTransaction(tx, {
      action: change.soldOut ? "menu.sold-out" : "menu.available",
      target: { type: "menu-item", id: item.id, label: item.name },
      actor: { id: null, label: STOCK_ACTOR_LABEL, type: "system" },
      reason: change.reason,
      before: { soldOut: !change.soldOut },
      after: { soldOut: change.soldOut },
      metadata: { cause: change.cause },
      ...(ctx.request && { request: ctx.request }),
    });
    const event = { type: "menu.changed", id: item.id } as const;
    for (const topic of MENU_TOPICS) ctx.events.add(topic, event);
  }
  if (changed.length > 0) afterCommit(() => ctx.cache.invalidate({ kind: "menu" }));
  return changed;
}

/**
 * Locks a serve for a recipe save (EPIC-09/D9) and answers it with its
 * item's id, name and station, or `null` for an unknown id. It locks the
 * menu item first, then the serve, as `retireServe` does; the caller locks
 * the recipe's stock items before it (D1: stock items, then menu items), so
 * a recipe save, a retire and a ticket's sold out never wait on each other
 * in a circle.
 */
export function lockServeForRecipe(tx: Tx, serveId: string): Promise<RecipeServeRow | null> {
  if (!isUuid(serveId)) return Promise.resolve(null);
  return lockServe(tx, serveId);
}

/**
 * Bumps the serve's version after its recipe changed, while it still has
 * `version` (DEC-0020); `RECORD_CHANGED` when someone changed it since.
 */
export function bumpServeVersion(
  tx: Tx,
  serveId: string,
  version: number,
): Promise<Result<unknown, RecordChanged>> {
  return bumpServeRow(tx, serveId, version);
}

export type { RecipeServeRow };
