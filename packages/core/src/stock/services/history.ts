import {
  STOCK_PAGE_SIZE,
  type StockMovementPage,
  type StockMovementQuery,
  type StockMovementView,
} from "@waldo/contracts";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { ticketLabel } from "../../service";
import { decodeStockCursor, encodeStockCursor } from "../domain/cursor";
import { historyRows, type HistoryRow } from "../repositories/history";
import { findStockItem } from "../repositories/shared";
import { assertAnyStation, BAD_CURSOR, STOCK_ITEM_NOT_FOUND, VIEW_STOCK } from "./shared";

/**
 * A stock item's history (FEATURE-0906; EPIC-09/D14): its movements, newest
 * first by `at` then `id`, `STOCK_PAGE_SIZE` a page with no other size,
 * each with the amount on hand after it, its ticket's label, the person
 * and the business date. `kinds` filters the rows, never the balances.
 */

const dateOf = (value: Date) => value.toISOString().slice(0, 10);

function toMovementView(row: HistoryRow): StockMovementView {
  return {
    id: row.id,
    at: row.at.toISOString(),
    kind: row.kind,
    quantity: row.quantity,
    balanceAfter: row.balanceAfter,
    reason: row.reason,
    ticket: row.ticket
      ? { id: row.ticket.id, label: ticketLabel(row.ticket.station, row.ticket.number) }
      : null,
    actor: row.actor,
    businessDate: row.businessDate ? dateOf(row.businessDate) : null,
  };
}

/**
 * `GET /stock/items/{id}/movements`: `stock.item.view` in any station
 * before saying whether the item exists, then in the item's own (403
 * `out-of-scope`, DEC-0017). An unknown id is `not_found`; a cursor this
 * item's history did not give is `validation` on `cursor`.
 */
export async function stockHistory(
  ctx: Ctx,
  id: string,
  query: StockMovementQuery,
): Promise<Result<StockMovementPage, DomainError>> {
  assertAnyStation(ctx, VIEW_STOCK);
  if (!isUuid(id)) return err(STOCK_ITEM_NOT_FOUND);
  const item = await findStockItem(ctx.db, id);
  if (!item) return err(STOCK_ITEM_NOT_FOUND);
  ctx.access.assert(ctx.actor, VIEW_STOCK, { scope: item.station });

  const after = query.cursor === undefined ? null : decodeStockCursor(item.id, query.cursor);
  if (query.cursor !== undefined && !after) return err(BAD_CURSOR);

  const rows = await historyRows(ctx.db, item.id, after, query.kinds ?? [], STOCK_PAGE_SIZE + 1);
  const page = rows.slice(0, STOCK_PAGE_SIZE);
  const last = page.at(-1);
  return ok({
    movements: page.map(toMovementView),
    nextCursor:
      rows.length > STOCK_PAGE_SIZE && last
        ? encodeStockCursor(item.id, { at: last.at, id: last.id })
        : null,
  });
}
