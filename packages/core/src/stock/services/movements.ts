import type { CountStock, ReceiveStock, StockItemView, WasteStock } from "@waldo/contracts";
import type { Tx } from "@waldo/db";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { DomainError } from "../../context";
import { withTx } from "../../transaction";
import { toUnits } from "../domain/quantity";
import { openDayId } from "../repositories/day";
import { itemFacts, markCounted, readMovedItem } from "../repositories/movements";
import { lockItems, type StockItemRow } from "../repositories/shared";
import { applyMovements } from "./ledger";
import {
  ARCHIVED,
  assertAnyStation,
  COUNT_REASON,
  movedSinceRead,
  noPackSize,
  RECEIVE_STOCK,
  RECORD_COUNT,
  RECORD_WASTE,
  recordStock,
  STOCK_ITEM_NOT_FOUND,
  stockChanged,
  toItemView,
  type StockCtx,
} from "./shared";

/**
 * Deliveries, waste and counts (FEATURE-0905; EPIC-09/D11, D13, D15, D18).
 * Each checks its permission before it reads, locks the item, refuses
 * before it writes anything (a refusal still commits the transaction, so
 * nothing may be written before one), moves `onHand` only through
 * `applyMovements`, dates the row by the open business day or none (D11),
 * writes its audit entry in the same transaction and answers the item
 * view. The route adds the `Idempotency-Key` (D16).
 */

type Answer = Result<StockItemView, DomainError>;

/**
 * Reads the venue's tracking once, before the transaction opens, and hands
 * `applyMovements` that value. Reading the flag inside the transaction needs
 * a second pool connection while the first is held, which waits until the
 * transaction times out once the pool is full (EPIC-09/D2's amendment).
 */
async function trackingReadFirst(ctx: StockCtx): Promise<StockCtx> {
  const tracking = await ctx.stockTracking();
  return { ...ctx, stockTracking: () => Promise.resolve(tracking) };
}

/**
 * Records a delivery (D13): one `receive` row of `+units`, the note as its
 * reason, and `stock.received`. `stock.delivery.receive`, admin's.
 */
export async function receiveStock(
  caller: StockCtx,
  id: string,
  input: ReceiveStock,
): Promise<Answer> {
  caller.access.assert(caller.actor, RECEIVE_STOCK);
  if (!isUuid(id)) return err(STOCK_ITEM_NOT_FOUND);
  const ctx = await trackingReadFirst(caller);

  return withTx(ctx.db, async (tx): Promise<Answer> => {
    const item = await lockedItem(tx, id);
    if (!item) return err(STOCK_ITEM_NOT_FOUND);
    if (item.archivedAt) return err(ARCHIVED);
    const units = toUnits(input, item.packSize);
    if (units === null) return err(noPackSize(item.unit));

    const note = input.note ?? null;
    const [moved] = await applyMovements(ctx, tx, [
      {
        stockItemId: item.id,
        kind: "receive",
        quantity: units,
        reason: note,
        actorId: ctx.actor.id,
        businessDayId: await openDayId(tx),
      },
    ]);
    await recordStock(
      ctx,
      tx,
      "stock.received",
      item,
      { onHand: moved!.before },
      { onHand: moved!.after, quantity: units },
      note,
    );
    return ok(await answer(tx, item.id));
  });
}

/**
 * Logs waste (D13): one `waste` row of `−units` with its reason, and
 * `stock.wasted`. `stock.waste.record` in the item's station: someone who
 * holds it in no station is refused before the item is read, someone of
 * the other station once it is (`out-of-scope`).
 */
export async function wasteStock(caller: StockCtx, id: string, input: WasteStock): Promise<Answer> {
  assertAnyStation(caller, RECORD_WASTE);
  if (!isUuid(id)) return err(STOCK_ITEM_NOT_FOUND);
  const ctx = await trackingReadFirst(caller);

  return withTx(ctx.db, async (tx): Promise<Answer> => {
    const item = await lockedItem(tx, id);
    if (!item) return err(STOCK_ITEM_NOT_FOUND);
    ctx.access.assert(ctx.actor, RECORD_WASTE, { scope: item.station });
    if (item.archivedAt) return err(ARCHIVED);
    const units = toUnits(input, item.packSize);
    if (units === null) return err(noPackSize(item.unit));

    const [moved] = await applyMovements(ctx, tx, [
      {
        stockItemId: item.id,
        kind: "waste",
        quantity: -units,
        reason: input.reason,
        actorId: ctx.actor.id,
        businessDayId: await openDayId(tx),
      },
    ]);
    await recordStock(
      ctx,
      tx,
      "stock.wasted",
      item,
      { onHand: moved!.before },
      { onHand: moved!.after, quantity: -units },
      input.reason,
    );
    return ok(await answer(tx, item.id));
  });
}

/**
 * Records a count (D13), under the item's lock: refused with
 * `moved_since_read` and `details.onHand` when `onHand` is no longer
 * `onHandSeen`; when it differs from `counted`, one `count_adjust` row of
 * `counted − onHand` with its required reason and `stock.count-corrected`;
 * when it matches, no row and no audit entry. Every count sets `countedAt`
 * and bumps `version`. `stock.count.record`, admin's.
 */
export async function countStock(caller: StockCtx, id: string, input: CountStock): Promise<Answer> {
  caller.access.assert(caller.actor, RECORD_COUNT);
  if (!isUuid(id)) return err(STOCK_ITEM_NOT_FOUND);
  const ctx = await trackingReadFirst(caller);

  return withTx(ctx.db, async (tx): Promise<Answer> => {
    const item = await lockedItem(tx, id);
    if (!item) return err(STOCK_ITEM_NOT_FOUND);
    if (item.archivedAt) return err(ARCHIVED);
    if (item.onHand !== input.onHandSeen) return err(movedSinceRead(item.onHand, item.unit));

    const difference = input.counted - item.onHand;
    if (difference !== 0) {
      if (!input.reason) return err(COUNT_REASON);
      await applyMovements(ctx, tx, [
        {
          stockItemId: item.id,
          kind: "count_adjust",
          quantity: difference,
          reason: input.reason,
          actorId: ctx.actor.id,
          businessDayId: await openDayId(tx),
        },
      ]);
      await recordStock(
        ctx,
        tx,
        "stock.count-corrected",
        item,
        { onHand: item.onHand },
        { onHand: input.counted, difference },
        input.reason,
      );
    } else {
      // Nothing moved, so the ledger signalled nothing: the screen still
      // shows when the item was last counted.
      stockChanged(ctx, item);
    }
    await markCounted(tx, item.id, ctx.clock.now());
    return ok(await answer(tx, item.id));
  });
}

/** The item, locked `FOR UPDATE` for the rest of the transaction, or `null`. */
async function lockedItem(tx: Tx, id: string): Promise<StockItemRow | null> {
  const [item] = await lockItems(tx, [id]);
  return item ?? null;
}

/** The item view after the write (D14). */
async function answer(tx: Tx, id: string): Promise<StockItemView> {
  return toItemView(await readMovedItem(tx, id), await itemFacts(tx, id));
}
