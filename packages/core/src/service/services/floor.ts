import type { OpenTabSummary, TableBoard, TicketView } from "@waldo/contracts";
import { userTopic } from "@waldo/contracts";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { withTx } from "../../transaction";
import { compareLabels } from "../../venue";
import { boardStatus } from "../domain/board";
import { isOwner } from "../domain/rules";
import { totalOf } from "../domain/totals";
import { openTabRows } from "../repositories/bills";
import { boardSections } from "../repositories/floor";
import { closeRoundIfServed, findTicket, markTicketServed } from "../repositories/tickets";
import { APPROVE, NOT_OWNER, OPEN_BILL, OPEN_TAB, SERVE, signals } from "./shared";
import { readTicket, TICKET_NOT_FOUND } from "./tickets";

const NOT_READY: DomainError = {
  code: "conflict",
  message: "This ticket is not ready yet",
};
const ALREADY_SERVED: DomainError = {
  code: "record_changed",
  message: "This ticket was already handled",
};
/** Who sees the floor's read models: whoever opens bills or tabs, and the cashier. */
const READERS = [OPEN_BILL, OPEN_TAB, APPROVE] as const;

function assertReader(ctx: Ctx): void {
  if (!READERS.some((permission) => ctx.access.can(ctx.actor, permission))) {
    ctx.access.assert(ctx.actor, OPEN_BILL);
  }
}

/**
 * The bill's owner marks a ready ticket served (D6): `ready → served`. In
 * the same transaction the round becomes served once none of its tickets is
 * left unserved. Signals `ticket.changed` on the station, `floor` and the
 * owner's own topic, for a bartender's other devices, and `round.changed` on
 * `cashier` and `floor` when the round closes.
 */
export async function markServed(ctx: Ctx, id: string): Promise<Result<TicketView, DomainError>> {
  ctx.access.assert(ctx.actor, SERVE);
  if (!isUuid(id)) return err(TICKET_NOT_FOUND);
  const sent = signals(ctx);

  const result = await withTx(ctx.db, async (tx): Promise<Result<TicketView, DomainError>> => {
    const ticket = await findTicket(tx, id);
    if (!ticket) return err(TICKET_NOT_FOUND);
    if (!isOwner(ctx.actor.id, ticket.round.bill)) return err(NOT_OWNER);

    const changed = await markTicketServed(tx, id, ctx.clock.now(), ctx.actor.id);
    if (!changed.ok) {
      return err(
        ticket.status === "queued" || ticket.status === "preparing" ? NOT_READY : ALREADY_SERVED,
      );
    }
    if (await closeRoundIfServed(tx, ticket.roundId)) {
      sent.add(["cashier", "floor"], { type: "round.changed", id: ticket.roundId });
    }
    sent.add([ticket.station, "floor", userTopic(ticket.round.bill.ownerId)], {
      type: "ticket.changed",
      id,
    });
    return ok(await readTicket(tx, id));
  });
  return result;
}

/**
 * Every live table by section (D8): free or occupied, its waiter, its open
 * bill's owner, total and most urgent status, and an open guest call as its
 * own badge. Sections in floor order, tables by label ("T2" before "T10").
 */
export async function tableBoard(ctx: Ctx): Promise<TableBoard> {
  assertReader(ctx);
  const sections = await boardSections(ctx.db);

  return {
    sections: sections.map((section) => ({
      id: section.id,
      name: section.name,
      tables: [...section.tables]
        .sort((a, b) => compareLabels(a.label, b.label))
        .map((table) => {
          const [bill] = table.bills;
          const [call] = table.calls;
          return {
            id: table.id,
            label: table.label,
            seats: table.seats,
            waiter: table.waiter,
            bill: bill
              ? {
                  id: bill.id,
                  owner: bill.owner,
                  total: totalOf(bill.rounds),
                  status: boardStatus(bill.rounds),
                }
              : null,
            call: call ? { id: call.id, createdAt: call.createdAt.toISOString() } : null,
          };
        }),
    })),
  };
}

/**
 * Open tabs, oldest first, with owner, total and when each was opened, so
 * the screen shows how long it has been open (D8). Uses `Bill(status, kind)`.
 */
export async function openTabs(ctx: Ctx): Promise<OpenTabSummary[]> {
  assertReader(ctx);
  const tabs = await openTabRows(ctx.db);
  return tabs.map((tab) => ({
    id: tab.id,
    tabName: tab.tabName ?? "",
    owner: tab.owner,
    total: totalOf(tab.rounds),
    openedAt: tab.openedAt.toISOString(),
  }));
}
