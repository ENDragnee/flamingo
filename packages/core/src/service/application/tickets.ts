import type { StationQueue, TicketView } from "@waldo/contracts";
import { userTopic } from "@waldo/contracts";
import { conditionalUpdate, withTx, type Db, type Prisma, type Tx } from "@waldo/db";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { notifier } from "../../staff";
import { billLabel, isOwner } from "../domain/rules";
import { ticketLabel, type Station } from "../domain/tickets";
import { ADVANCE, signals } from "./shared";

/** `VenueSettings.lateTicketMinutes` when the settings row does not exist yet. */
const DEFAULT_LATE_MINUTES = 15;
/** The queue shows tickets served in the last two hours (D8). */
const SERVED_WINDOW_MS = 2 * 60 * 60 * 1000;

export const TICKET_NOT_FOUND: DomainError = { code: "not_found", message: "No such ticket" };
const ALREADY_HANDLED: DomainError = {
  code: "record_changed",
  message: "This ticket was already handled",
};
const NOT_OWN_TAB: DomainError = {
  code: "forbidden",
  message: "Serve at the counter is only for a bar ticket on your own tab",
};

export const TICKET_SELECT = {
  id: true,
  roundId: true,
  station: true,
  number: true,
  status: true,
  approvedAt: true,
  readyAt: true,
  servedAt: true,
  version: true,
  items: {
    select: { itemName: true, serveName: true, quantity: true, note: true },
    orderBy: { id: "asc" },
  },
  round: {
    select: {
      bill: {
        select: {
          id: true,
          kind: true,
          tabName: true,
          ownerId: true,
          table: { select: { label: true } },
          owner: { select: { id: true, name: true } },
        },
      },
    },
  },
} as const satisfies Prisma.TicketSelect;
type TicketRow = Prisma.TicketGetPayload<{ select: typeof TICKET_SELECT }>;

export function ticketView(ticket: TicketRow): TicketView {
  const { bill } = ticket.round;
  return {
    id: ticket.id,
    station: ticket.station,
    number: ticket.number,
    label: ticketLabel(ticket.station, ticket.number),
    status: ticket.status,
    bill: { id: bill.id, label: billLabel(bill), kind: bill.kind },
    owner: bill.owner,
    items: ticket.items,
    approvedAt: ticket.approvedAt.toISOString(),
    readyAt: ticket.readyAt?.toISOString() ?? null,
    servedAt: ticket.servedAt?.toISOString() ?? null,
    version: ticket.version,
  };
}

export async function readTicket(db: Db | Tx, id: string): Promise<TicketView> {
  return ticketView(await db.ticket.findUniqueOrThrow({ where: { id }, select: TICKET_SELECT }));
}

/**
 * One station's queue (D8): its queued tickets oldest first, "Ready for
 * pickup" in the order they became ready, and those served in the last two
 * hours, newest first. Only that station's tickets: the bar queue never
 * shows a kitchen ticket. Late is worked out on the screen from
 * `lateTicketMinutes` (D6). Uses `Ticket(station, status, approvedAt)`.
 */
export async function stationQueue(ctx: Ctx, station: Station): Promise<StationQueue> {
  ctx.access.assert(ctx.actor, ADVANCE, { scope: station });
  const since = new Date(ctx.clock.now().getTime() - SERVED_WINDOW_MS);
  const [queued, ready, served, settings] = await Promise.all([
    ctx.db.ticket.findMany({
      where: { station, status: "queued" },
      select: TICKET_SELECT,
      orderBy: [{ approvedAt: "asc" }, { id: "asc" }],
    }),
    ctx.db.ticket.findMany({
      where: { station, status: "ready" },
      select: TICKET_SELECT,
      orderBy: [{ readyAt: "asc" }, { id: "asc" }],
    }),
    ctx.db.ticket.findMany({
      where: { station, status: "served", servedAt: { gte: since } },
      select: TICKET_SELECT,
      orderBy: [{ servedAt: "desc" }, { id: "desc" }],
    }),
    ctx.db.venueSettings.findUnique({ where: { id: 1 }, select: { lateTicketMinutes: true } }),
  ]);
  return {
    station,
    queued: queued.map(ticketView),
    ready: ready.map(ticketView),
    served: served.map(ticketView),
    lateTicketMinutes: settings?.lateTicketMinutes ?? DEFAULT_LATE_MINUTES,
  };
}

/**
 * Refuses someone who may advance no station before saying whether the
 * ticket exists, then reads the ticket and checks its station's scope.
 */
async function stationTicket(ctx: Ctx, db: Db | Tx, id: string) {
  if (!["bar", "kitchen"].some((scope) => ctx.access.can(ctx.actor, ADVANCE, { scope }))) {
    ctx.access.assert(ctx.actor, ADVANCE, { scope: "bar" });
  }
  if (!isUuid(id)) return null;
  const ticket = await db.ticket.findUnique({ where: { id }, select: TICKET_SELECT });
  if (ticket) ctx.access.assert(ctx.actor, ADVANCE, { scope: ticket.station });
  return ticket;
}

/**
 * Marks a queued ticket ready (D6): `queued → ready` with `readyAt`, by
 * whoever holds `service.ticket.advance` for its station. It moves to "Ready
 * for pickup", and the bill's owner gets a `ticket_ready` notification
 * unless the owner marked it. Signals `ticket.changed` on the station,
 * `floor` and the owner's topic.
 */
export async function markReady(ctx: Ctx, id: string): Promise<Result<TicketView, DomainError>> {
  const notices = notifier(ctx);
  const sent = signals(ctx);

  const result = await withTx(ctx.db, async (tx): Promise<Result<TicketView, DomainError>> => {
    const ticket = await stationTicket(ctx, tx, id);
    if (!ticket) return err(TICKET_NOT_FOUND);
    const changed = await conditionalUpdate(tx.ticket, {
      where: { id: ticket.id, status: "queued" },
      data: { status: "ready", readyAt: ctx.clock.now(), version: { increment: 1 } },
    });
    if (!changed.ok) return err(ALREADY_HANDLED);
    // Stock use (`add-stock`) plugs in here, in this transaction (D6).

    const view = await readTicket(tx, ticket.id);
    const { bill } = ticket.round;
    if (!isOwner(ctx.actor.id, bill)) {
      const where = bill.kind === "table" ? `Table ${billLabel(bill)}` : billLabel(bill);
      await notices.notify(tx, {
        recipientId: bill.ownerId,
        kind: "ticket_ready",
        title: `${where}: ${view.label} is ready for pickup`,
        href: `/floor/bills/${bill.id}`,
        entityType: "ticket",
        entityId: ticket.id,
      });
    }
    sent.add([ticket.station, "floor", userTopic(bill.ownerId)], {
      type: "ticket.changed",
      id: ticket.id,
    });
    return ok(view);
  });

  if (result.ok) {
    sent.send();
    notices.signal();
  }
  return result;
}

/**
 * "Serve" at the counter (D6): a bar ticket on a tab the bartender owns goes
 * from queued or ready straight to served, `readyAt` and `servedAt`
 * together. Refused on anyone else's bill. When it was the round's last
 * unserved ticket, the round is served too. Signals `ticket.changed` on
 * `bar` and `floor`.
 */
export async function counterServe(ctx: Ctx, id: string): Promise<Result<TicketView, DomainError>> {
  const sent = signals(ctx);

  const result = await withTx(ctx.db, async (tx): Promise<Result<TicketView, DomainError>> => {
    const ticket = await stationTicket(ctx, tx, id);
    if (!ticket) return err(TICKET_NOT_FOUND);
    const { bill } = ticket.round;
    if (ticket.station !== "bar" || bill.kind !== "tab" || !isOwner(ctx.actor.id, bill)) {
      return err(NOT_OWN_TAB);
    }
    if (ticket.status !== "queued" && ticket.status !== "ready") return err(ALREADY_HANDLED);

    const now = ctx.clock.now();
    const changed = await conditionalUpdate(tx.ticket, {
      // The status read above, so a ticket that changed since is not overwritten.
      where: { id: ticket.id, status: ticket.status },
      data: {
        status: "served",
        readyAt: ticket.readyAt ?? now,
        servedAt: now,
        servedById: ctx.actor.id,
        version: { increment: 1 },
      },
    });
    if (!changed.ok) return err(ALREADY_HANDLED);
    // Stock use (`add-stock`) plugs in here, in this transaction (D6).

    if (await closeRoundIfServed(tx, ticket.roundId)) {
      sent.add(["cashier", "floor"], { type: "round.changed", id: ticket.roundId });
    }
    sent.add(["bar", "floor"], { type: "ticket.changed", id: ticket.id });
    return ok(await readTicket(tx, ticket.id));
  });

  if (result.ok) sent.send();
  return result;
}

/**
 * Moves an approved round to served once none of its tickets is left
 * unserved (D6), in one statement, so two last tickets served at once close
 * it once. True when it did.
 */
export async function closeRoundIfServed(tx: Tx, roundId: string): Promise<boolean> {
  const closed = await tx.$executeRaw`
    UPDATE "Round" SET status = 'served', version = version + 1
     WHERE id = ${roundId}::uuid AND status = 'approved'
       AND NOT EXISTS (
         SELECT 1 FROM "Ticket" t
          WHERE t."roundId" = ${roundId}::uuid AND t.status NOT IN ('served', 'cancelled'))`;
  return closed > 0;
}
