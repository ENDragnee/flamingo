import { conditionalUpdate, type Db, type Prisma, type Tx } from "@waldo/db";
import { newId } from "@waldo/shared";

type Station = "bar" | "kitchen";

/** `VenueSettings.lateTicketMinutes` when the settings row does not exist yet. */
const DEFAULT_LATE_MINUTES = 15;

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
export type TicketRow = Prisma.TicketGetPayload<{ select: typeof TICKET_SELECT }>;

/** The ticket, or `null`. */
export function findTicket(db: Db | Tx, id: string): Promise<TicketRow | null> {
  return db.ticket.findUnique({ where: { id }, select: TICKET_SELECT });
}

export function findTicketRow(db: Db | Tx, id: string): Promise<TicketRow> {
  return db.ticket.findUniqueOrThrow({ where: { id }, select: TICKET_SELECT });
}

/** The station's queued tickets, oldest first. Uses `Ticket(station, status, approvedAt)`. */
export function queuedTickets(db: Db | Tx, station: Station): Promise<TicketRow[]> {
  return db.ticket.findMany({
    where: { station, status: "queued" },
    select: TICKET_SELECT,
    orderBy: [{ approvedAt: "asc" }, { id: "asc" }],
  });
}

/** The station's ready tickets, in the order they became ready. */
export function readyTickets(db: Db | Tx, station: Station): Promise<TicketRow[]> {
  return db.ticket.findMany({
    where: { station, status: "ready" },
    select: TICKET_SELECT,
    orderBy: [{ readyAt: "asc" }, { id: "asc" }],
  });
}

/** The station's tickets served since `since`, newest first. */
export function servedTicketsSince(
  db: Db | Tx,
  station: Station,
  since: Date,
): Promise<TicketRow[]> {
  return db.ticket.findMany({
    where: { station, status: "served", servedAt: { gte: since } },
    select: TICKET_SELECT,
    orderBy: [{ servedAt: "desc" }, { id: "desc" }],
  });
}

/** The venue's `lateTicketMinutes`. */
export async function lateTicketMinutesOf(db: Db | Tx): Promise<number> {
  const settings = await db.venueSettings.findUnique({
    where: { id: 1 },
    select: { lateTicketMinutes: true },
  });
  return settings?.lateTicketMinutes ?? DEFAULT_LATE_MINUTES;
}

/**
 * The day's next ticket number at `station` (DEC-0034): one upsert on the
 * `(businessDayId, station)` counter, whose row lock serializes approvals
 * and rolls back with a failed one, so numbers have no gaps.
 */
export async function nextTicketNumber(
  tx: Tx,
  businessDayId: string,
  station: Station,
): Promise<number> {
  const [row] = await tx.$queryRaw<{ last: number }[]>`
    INSERT INTO "TicketCounter" ("businessDayId", "station", "last")
    VALUES (${businessDayId}::uuid, ${station}::"Station", 1)
    ON CONFLICT ("businessDayId", "station")
    DO UPDATE SET "last" = "TicketCounter"."last" + 1
    RETURNING "last"`;
  return row!.last;
}

export function insertTicket(
  tx: Tx,
  ticket: {
    roundId: string;
    businessDayId: string;
    station: Station;
    number: number;
    approvedAt: Date;
  },
): Promise<{ id: string }> {
  return tx.ticket.create({
    data: {
      id: newId(),
      roundId: ticket.roundId,
      businessDayId: ticket.businessDayId,
      station: ticket.station,
      number: ticket.number,
      approvedAt: ticket.approvedAt,
    },
    select: { id: true },
  });
}

/** `queued → ready`; `RECORD_CHANGED` when the ticket is no longer queued. */
export function markTicketReady(tx: Tx, id: string, readyAt: Date) {
  return conditionalUpdate(tx.ticket, {
    where: { id, status: "queued" },
    data: { status: "ready", readyAt, version: { increment: 1 } },
  });
}

/** `ready → served`; `RECORD_CHANGED` when the ticket is not ready. */
export function markTicketServed(tx: Tx, id: string, servedAt: Date, servedById: string) {
  return conditionalUpdate(tx.ticket, {
    where: { id, status: "ready" },
    data: {
      status: "served",
      servedAt,
      servedById,
      version: { increment: 1 },
    },
  });
}

/**
 * Serves the ticket while it is still in `status`, the one read before, so a
 * ticket that changed since is not overwritten; `RECORD_CHANGED` otherwise.
 */
export function serveFrom(
  tx: Tx,
  id: string,
  status: TicketRow["status"],
  served: { readyAt: Date; servedAt: Date; servedById: string },
) {
  return conditionalUpdate(tx.ticket, {
    where: { id, status },
    data: {
      status: "served",
      readyAt: served.readyAt,
      servedAt: served.servedAt,
      servedById: served.servedById,
      version: { increment: 1 },
    },
  });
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

/** Moves the bill's tickets in `statuses` to `cancelled`. */
export function cancelTickets(
  tx: Tx,
  billId: string,
  statuses: TicketRow["status"][],
): Promise<{ id: string; station: Station }[]> {
  return tx.ticket.updateManyAndReturn({
    where: { round: { billId }, status: { in: statuses } },
    data: { status: "cancelled", version: { increment: 1 } },
    select: { id: true, station: true },
  });
}

/**
 * What a ticket's `ticketPrepared` hook is given (EPIC-09/D2): its day and
 * its lines' serves and quantities. Read only when a hook is wired.
 */
export async function preparedTicketOf(
  tx: Tx,
  id: string,
): Promise<{
  id: string;
  station: Station;
  businessDayId: string;
  lines: { serveId: string; quantity: number }[];
}> {
  const ticket = await tx.ticket.findUniqueOrThrow({
    where: { id },
    select: {
      id: true,
      station: true,
      businessDayId: true,
      items: { select: { serveId: true, quantity: true }, orderBy: { id: "asc" } },
    },
  });
  return {
    id: ticket.id,
    station: ticket.station,
    businessDayId: ticket.businessDayId,
    lines: ticket.items.map(({ serveId, quantity }) => ({ serveId, quantity })),
  };
}
