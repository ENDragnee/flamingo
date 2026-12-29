import type { Tx } from "@waldo/db";
import type { Ctx } from "../../context";
import type { PreparedTicket } from "../../service";
import { ticketUse } from "../domain/amounts";
import { recipesOf } from "../repositories/usage";
import { applyMovements } from "./ledger";
import type { StockTracking } from "./shared";

/**
 * Stock used by a ticket (FEATURE-0904; EPIC-09/D2, D3): the `ticketPrepared`
 * hook, inside the ticket's transaction right after its conditional
 * update. It returns at once while `stockTracking()` is false; else it reads
 * the lines' recipes and calls `applyMovements` with one `consume` row per
 * stock item, the ticket's id and its business day. It checks no
 * permission: the ticket's use case did.
 */
export type UseForTicket = (
  ctx: Ctx & { stockTracking: StockTracking },
  tx: Tx,
  ticket: PreparedTicket,
) => Promise<void>;

/**
 * Lowers the stock a ticket uses, once, on its first `readyAt` (D2): per
 * stock item, the sum over the lines of `ceil(quantity × line × (1 + loss))`
 * (D3), as one `consume` row of minus that amount, dated by the ticket's own
 * business day (D11), whatever the clock says. A serve with no recipe uses
 * nothing; the stock may go below zero (D7). The partial unique index
 * `stock_movement_consume_once` refuses a second use of one ticket, so a
 * path that forgot the ticket's conditional update fails loudly. A ticket
 * cancelled later keeps its rows (D2).
 */
export const useForTicket: UseForTicket = async (ctx, tx, ticket) => {
  if (!(await ctx.stockTracking())) return;
  const components = await recipesOf(
    tx,
    ticket.lines.map((line) => line.serveId),
  );
  if (components.length === 0) return;
  const used = ticketUse(ticket.lines, components).filter(({ amount }) => amount > 0);
  if (used.length === 0) return;
  await applyMovements(
    ctx,
    tx,
    used.map(({ stockItemId, amount }) => ({
      stockItemId,
      kind: "consume",
      quantity: -amount,
      ticketId: ticket.id,
      actorId: ctx.actor.id,
      businessDayId: ticket.businessDayId,
    })),
  );
};
