import type { StockMovementKind } from "@waldo/contracts";
import type { Tx } from "@waldo/db";
import type { Ctx } from "../../context";
import { setStockSoldOut, type StockSoldOutChange } from "../../menu";
import { notifier } from "../../staff";
import { perServing } from "../domain/amounts";
import { lowStockCrossing } from "../domain/low-stock";
import { lowStockTitle, soldOutReason, stockItemHref } from "../domain/notice";
import { servingsLeft, type ServingComponent } from "../domain/servings";
import { soldOutChange, soldOutVerdict } from "../domain/sold-out";
import { afterCommit } from "../repositories/commit";
import { insertMovements, moveOnHand } from "../repositories/ledger";
import { servingRows } from "../repositories/servings";
import { holdersOf, lockItems, type StockItemRow } from "../repositories/shared";
import { soldOutRows } from "../repositories/sold-out";
import { VIEW_STOCK, type StockTracking } from "./shared";

/**
 * The one writer of `onHand` (EPIC-09/D1). Every movement, a ticket's use
 * included, goes through `applyMovements` inside the caller's transaction.
 */

/**
 * What the ledger needs: no actor of its own (each movement names its
 * actor), so a ticket's hook and a request's use case both pass theirs.
 */
export type LedgerCtx = Pick<Ctx, "clock" | "events" | "cache" | "audit"> & {
  request?: Ctx["request"];
  stockTracking: StockTracking;
};

/** One movement to record. */
export interface NewMovement {
  stockItemId: string;
  kind: StockMovementKind;
  /** Signed base units: receipts and reversals add, use and waste take away. */
  quantity: number;
  reason?: string | null;
  /** Set exactly for `consume` and `reverse` (`stock_movement_ticket`). */
  ticketId?: string | null;
  actorId: string;
  /** The ticket's day for `consume`; the open day, else `null`, for the rest (D11). */
  businessDayId: string | null;
}

/** One item after the movements: its row as locked, and `onHand` before and after. */
export interface MovedStockItem {
  item: StockItemRow;
  before: number;
  after: number;
}

/**
 * Records `movements` and does what follows them, in `tx` (D1, D5, D8, D17):
 *
 * 1. locks the items `FOR UPDATE` in `id` order (after the ticket, before
 *    the menu items);
 * 2. inserts the rows, all at `ctx.clock.now()`;
 * 3. moves each item's `onHand` by the sum of its rows, before and after;
 * 4. on a fall to or below `lowAt`, notifies the holders of
 *    `stock.item.view` in the item's station; on a rise above it, dismisses
 *    the item's `low_stock` notifications; the inboxes are cleared after
 *    commit;
 * 5. signals `stock.changed` once per item on its station, and on `floor`
 *    and `cashier` when servings left of a serve using it changed;
 * 6. with tracking on, works out again the sold out of the menu items whose
 *    live serves use a touched item, through `menu.setStockSoldOut`.
 *
 * Answers each touched item, in `id` order. An unknown stock item throws:
 * the caller has already read the items it moves. No permission is
 * checked: the caller's use case did.
 */
export async function applyMovements(
  ctx: LedgerCtx,
  tx: Tx,
  movements: readonly NewMovement[],
): Promise<MovedStockItem[]> {
  if (movements.length === 0) return [];
  const items = await lockItems(
    tx,
    movements.map((movement) => movement.stockItemId),
  );
  const byId = new Map(items.map((item) => [item.id, item]));
  const missing = movements.find((movement) => !byId.has(movement.stockItemId));
  if (missing) throw new Error(`No stock item ${missing.stockItemId}`);

  const at = ctx.clock.now();
  await insertMovements(
    tx,
    movements.map((movement) => ({
      stockItemId: movement.stockItemId,
      kind: movement.kind,
      quantity: movement.quantity,
      reason: movement.reason ?? null,
      ticketId: movement.ticketId ?? null,
      actorId: movement.actorId,
      businessDayId: movement.businessDayId,
      at,
    })),
  );

  const deltas = new Map<string, number>();
  for (const movement of movements) {
    deltas.set(movement.stockItemId, (deltas.get(movement.stockItemId) ?? 0) + movement.quantity);
  }
  const moved = await moveOnHand(
    tx,
    items.map((item) => ({ id: item.id, delta: deltas.get(item.id) ?? 0 })),
  );
  const amounts = new Map(moved.map((row) => [row.id, row]));
  const result = items.map((item) => {
    const { before, after } = amounts.get(item.id)!;
    return { item: { ...item, onHand: after }, before, after };
  });

  await lowStock(ctx, tx, result);

  const tracking = await ctx.stockTracking();
  const ordering = tracking ? await servingsChanged(tx, result) : new Set<string>();
  for (const { item } of result) {
    const event = { type: "stock.changed", id: item.id } as const;
    ctx.events.add(item.station, event);
    if (ordering.has(item.id)) {
      ctx.events.add("floor", event);
      ctx.events.add("cashier", event);
    }
  }

  if (tracking) await workOutSoldOut(ctx, tx, { stockItemIds: [...byId.keys()] }, "movement");
  return result;
}

/** D8: notify on the crossing down, dismiss on the crossing up. */
async function lowStock(ctx: LedgerCtx, tx: Tx, moved: readonly MovedStockItem[]): Promise<void> {
  const notices = notifier(ctx);
  let touched = false;
  for (const { item, before, after } of moved) {
    const crossing = lowStockCrossing(before, after, item.lowAt);
    if (crossing === "down") {
      const title = lowStockTitle(item.name, after, item.unit);
      for (const holder of await holdersOf(tx, VIEW_STOCK, item.station)) {
        await notices.notify(tx, {
          recipientId: holder.id,
          kind: "low_stock",
          title,
          href: stockItemHref(item.id),
          entityType: "stock-item",
          entityId: item.id,
        });
      }
      touched = true;
    } else if (crossing === "up") {
      await notices.dismiss(tx, {
        kind: "low_stock",
        entityType: "stock-item",
        entityId: item.id,
      });
      touched = true;
    }
  }
  if (touched) afterCommit(() => notices.cleared());
}

/**
 * The touched items some serve's servings left changed for (D4, D17): the
 * serves using them, worked out with each item's amount before and after.
 */
async function servingsChanged(tx: Tx, moved: readonly MovedStockItem[]): Promise<Set<string>> {
  const before = new Map(moved.map(({ item, before: amount }) => [item.id, amount]));
  const rows = await servingRows(tx, { stockItemIds: [...before.keys()] });
  const changed = new Set<string>();
  for (const row of rows) {
    const then = row.components.map((component) =>
      before.has(component.stockItemId)
        ? { ...component, onHand: before.get(component.stockItemId)! }
        : component,
    );
    if (servingsLeft(then) === servingsLeft(row.components)) continue;
    for (const component of row.components) {
      if (before.has(component.stockItemId)) changed.add(component.stockItemId);
    }
  }
  return changed;
}

/**
 * Works out the sold out of the menu items in `scope` again (D5), with
 * tracking on, and hands the ones whose stored `out_of_stock` differs to
 * `menu.setStockSoldOut`. A `manual` reason is never touched. The reason
 * names the stock that ran out, or the stock that is back. Answers the ids
 * changed. Shared by the ledger, a recipe save (D9) and the job (D19).
 */
export async function workOutSoldOut(
  ctx: Pick<LedgerCtx, "events" | "cache" | "audit" | "request">,
  tx: Tx,
  scope: Parameters<typeof soldOutRows>[1],
  cause: StockSoldOutChange["cause"],
): Promise<string[]> {
  const rows = await soldOutRows(tx, scope);
  const changes: StockSoldOutChange[] = [];
  for (const row of rows) {
    const left = row.serves.map((serve) => servingsLeft(serve.components));
    const soldOut = soldOutChange(row.soldOutReason, soldOutVerdict(true, left));
    if (soldOut === null) continue;
    const components = row.serves.flatMap((serve) => serve.components);
    const names = soldOut
      ? components.filter((component) => emptyFor(component)).map((component) => component.name)
      : components.map((component) => component.name);
    changes.push({
      itemId: row.id,
      soldOut,
      reason: soldOutReason(soldOut, [...new Set(names)]),
      cause,
    });
  }
  if (changes.length === 0) return [];
  return setStockSoldOut(ctx, tx, changes);
}

/** A component with not one serving left. */
function emptyFor(component: ServingComponent): boolean {
  return Math.max(component.onHand, 0) < perServing(component.quantity, component.lossBp);
}
