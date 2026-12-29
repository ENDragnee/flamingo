import { STOCK_MESSAGES } from "@waldo/contracts";
import type { Ctx } from "../../context";
import { setStockSoldOut } from "../../menu";
import { withTx } from "../../transaction";
import { outOfStockItems, tryLockStockSync } from "../repositories/sync";
import { workOutSoldOut } from "./ledger";
import type { StockTracking } from "./shared";

/**
 * What the job touches: no actor, so no permission check, and its audit
 * entries name "Stock" (EPIC-09/D18, D19). `stockTracking` is the venue's
 * `stock` flag.
 */
export type StockSyncCtx = Pick<Ctx, "db" | "events" | "cache" | "audit"> & {
  stockTracking: StockTracking;
};

/** What a run answers for the scheduler's log. */
export type StockSyncResult =
  | { ran: false }
  | { ran: true; tracking: boolean; soldOut: number; available: number };

/**
 * The `stock-sync` job, every minute (FEATURE-0907; EPIC-09/D5, D19). It
 * catches what no movement touches: the `stock` flag switched on or off, a
 * serve added to or retired from an item, a manual sold out cleared while
 * the stock was empty.
 *
 * It reads `stockTracking()` once, before its transaction opens: reading
 * the flag inside one takes a second pooled connection. Then, in one
 * transaction under its advisory lock (an overlapping run does nothing,
 * `ran: false`):
 *
 * - with tracking on, it works out the verdict of every menu item with a
 *   live serve (`workOutSoldOut` over `"all"`, cause `sync`) and hands the
 *   ones whose stored `out_of_stock` differs to `menu.setStockSoldOut`;
 * - with tracking off, every `out_of_stock` item becomes available, with
 *   the reason "Stock tracking switched off".
 *
 * A `manual` reason is never touched. With nothing to change it writes and
 * signals nothing. It runs whatever the flag says.
 */
export async function syncStock(ctx: StockSyncCtx): Promise<StockSyncResult> {
  const tracking = await ctx.stockTracking();
  return withTx(ctx.db, async (tx) => {
    if (!(await tryLockStockSync(tx))) return { ran: false };
    if (!tracking) {
      const changed = await setStockSoldOut(
        ctx,
        tx,
        (await outOfStockItems(tx)).map((itemId) => ({
          itemId,
          soldOut: false,
          reason: STOCK_MESSAGES.trackingOff,
          cause: "sync" as const,
        })),
      );
      return { ran: true, tracking, soldOut: 0, available: changed.length };
    }
    const changed = await workOutSoldOut(ctx, tx, "all", "sync");
    const soldOut = (await outOfStockItems(tx, changed)).length;
    return { ran: true, tracking, soldOut, available: changed.length - soldOut };
  });
}
