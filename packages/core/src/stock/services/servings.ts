import type { ServingsLeft } from "@waldo/contracts";
import type { Tx } from "@waldo/db";
import { ok, type Result } from "@waldo/shared";
import type { DomainError } from "../../context";
import { servingsLeft } from "../domain/servings";
import { servingRows, type ServingRow } from "../repositories/servings";
import { VIEW_MENU, type StockCtx, type StockTracking } from "./shared";

/**
 * Servings left for `service` (FEATURE-0904; EPIC-09/D4): the
 * `servingsLeft` hook, which `addDraftItem` and `sendRound` call with the
 * serves they add or send. It answers the tracked ones among `serveIds`
 * (a serve not in the answer is not tracked), and nothing while
 * `stockTracking()` is false. `servingsLeftFor` beside it is the read
 * behind `GET /stock/servings-left`.
 */
export type ServingsLeftHook = (
  tx: Tx,
  serveIds: readonly string[],
  stockTracking: StockTracking,
) => Promise<ReadonlyMap<string, number>>;

/** Each tracked serve's servings left, by serve id (D4). */
function leftOf(rows: readonly ServingRow[]): Map<string, number> {
  const left = new Map<string, number>();
  for (const row of rows) {
    const count = servingsLeft(row.components);
    if (count !== null) left.set(row.serveId, count);
  }
  return left;
}

/**
 * The hook (D4): servings left of the given serves, read in the draft's or
 * the send's transaction; empty while tracking is off, so nothing is
 * refused. `addDraftItem` refuses a serve at 0 with `none_left`, and
 * `sendRound` counts a line at 0 as unavailable; more than are left is
 * allowed, since stock never blocks service beyond zero (D7).
 */
export const servingsLeftHook: ServingsLeftHook = async (tx, serveIds, stockTracking) => {
  if (serveIds.length === 0 || !(await stockTracking())) return new Map();
  return leftOf(await servingRows(tx, { serveIds }));
};

/**
 * `GET /stock/servings-left` (D4, D16): every tracked live serve of a shown
 * item with its servings left, by `menu.item.view`, so waiters and the
 * cashier read it with no stock permission; `{ tracking: false, serves: []
 * }` while the venue does not track stock. One query, uncached (D20).
 */
export async function servingsLeftFor(ctx: StockCtx): Promise<Result<ServingsLeft, DomainError>> {
  ctx.access.assert(ctx.actor, VIEW_MENU);
  if (!(await ctx.stockTracking())) return ok({ tracking: false, serves: [] });
  const left = leftOf(await servingRows(ctx.db, "all"));
  return ok({
    tracking: true,
    serves: [...left].map(([serveId, count]) => ({ serveId, left: count })),
  });
}
