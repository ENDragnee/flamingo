import { conditionalUpdate, type Db, type Tx } from "@waldo/db";
import type { ReservationWindow } from "../domain/reservation";

/** Seating's queries (EPIC-05/D8): the chosen table, its clashes, the candidates and the move. */

/** A live table as seating reads it: where it is, its seats and its waiter. */
export interface SeatingTable {
  id: string;
  label: string;
  seats: number;
  sectionId: string;
  waiter: { id: string; name: string } | null;
}

/**
 * The live table in a live section, locked for the rest of the transaction
 * so it cannot be removed or moved while the reservation is seated at it,
 * and so seating queues with the bookings of that table (`lockLiveTable`,
 * D5). `null` when there is none.
 */
export async function lockSeatingTable(tx: Tx, id: string): Promise<SeatingTable | null> {
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT t."id" FROM "DiningTable" t
    JOIN "Section" s ON s."id" = t."sectionId"
    WHERE t."id" = ${id}::uuid AND t."removedAt" IS NULL AND s."removedAt" IS NULL
    FOR NO KEY UPDATE OF t`;
  if (locked.length === 0) return null;
  return tx.diningTable.findUniqueOrThrow({
    where: { id },
    select: {
      id: true,
      label: true,
      seats: true,
      sectionId: true,
      waiter: { select: { id: true, name: true } },
    },
  });
}

/** What the overlap answer names of the clashing booking (D5). */
export interface TableClash {
  id: string;
  guestName: string;
  startsAt: Date;
  endsAt: Date;
}

/**
 * The first other live reservation on the table whose window meets
 * `window` (D5). Uses `(tableId, startsAt)`.
 */
export function findTableClash(
  db: Db | Tx,
  tableId: string,
  reservationId: string,
  window: ReservationWindow,
): Promise<TableClash | null> {
  return db.reservation.findFirst({
    where: {
      tableId,
      id: { not: reservationId },
      status: { in: ["booked", "seated"] },
      startsAt: { lt: window.endsAt },
      endsAt: { gt: window.startsAt },
    },
    orderBy: { startsAt: "asc" },
    select: { id: true, guestName: true, startsAt: true, endsAt: true },
  });
}

/**
 * Every live table of every live section in floor order (sections by their
 * order, then name), with its waiter, whether it has an open bill, and its
 * live reservations that meet `window`.
 */
export async function seatingCandidates(db: Db | Tx, window: ReservationWindow) {
  const sections = await db.section.findMany({
    where: { removedAt: null },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      tables: {
        where: { removedAt: null },
        select: {
          id: true,
          label: true,
          seats: true,
          waiter: { select: { id: true, name: true } },
          bills: { where: { status: "open" }, take: 1, select: { id: true } },
          reservations: {
            where: {
              status: { in: ["booked", "seated"] },
              startsAt: { lt: window.endsAt },
              endsAt: { gt: window.startsAt },
            },
            select: { id: true, status: true, startsAt: true, endsAt: true },
          },
        },
      },
    },
  });
  return sections;
}

/**
 * `booked → seated` at `tableId` with its bill (D8), as a conditional update
 * on the status, so of two staff seating one reservation the second gets
 * `RECORD_CHANGED`. A clash saved at the same moment is refused by
 * `reservation_no_overlap` (`isOverlapViolation`).
 */
export function markSeated(
  tx: Tx,
  id: string,
  seat: {
    tableId: string;
    billId: string;
    seatedAt: Date;
    seatedById: string;
    overCapacityOk: boolean;
  },
) {
  return conditionalUpdate(tx.reservation, {
    where: { id, status: "booked" },
    data: { status: "seated", ...seat, version: { increment: 1 } },
  });
}
