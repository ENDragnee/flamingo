import type { Db, Tx } from "@waldo/db";

/**
 * The folio's own writes and reads (EPIC-06/D16 to D18). `FolioLine` is
 * append-only (trigger): a line is only ever inserted. The shared selects
 * and locks are in `records.ts`.
 */

/** A `payment` line: minus the payment's amount, linked to it (D17). */
export async function insertPaymentLine(
  tx: Tx,
  line: {
    folioId: string;
    paymentId: string;
    amount: number;
    description: string;
    postedById: string;
    businessDayId: string | null;
    postedAt: Date;
  },
): Promise<void> {
  await tx.folioLine.create({
    data: {
      folioId: line.folioId,
      kind: "payment",
      paymentId: line.paymentId,
      amount: -line.amount,
      description: line.description,
      postedById: line.postedById,
      businessDayId: line.businessDayId,
      postedAt: line.postedAt,
    },
  });
}

/** A `reversal` line: the opposite of the line it reverses, with the reason (D18). */
export async function insertReversalLine(
  tx: Tx,
  line: {
    folioId: string;
    reversesId: string;
    amount: number;
    description: string;
    reason: string;
    postedById: string;
    businessDayId: string | null;
    postedAt: Date;
  },
): Promise<string> {
  const row = await tx.folioLine.create({
    data: {
      folioId: line.folioId,
      kind: "reversal",
      reversesId: line.reversesId,
      amount: -line.amount,
      description: line.description,
      reason: line.reason,
      postedById: line.postedById,
      businessDayId: line.businessDayId,
      postedAt: line.postedAt,
    },
    select: { id: true },
  });
  return row.id;
}

/** A moved room charge on the right room's folio, for the same payment (D18). */
export async function insertMovedChargeLine(
  tx: Tx,
  line: {
    folioId: string;
    paymentId: string;
    amount: number;
    description: string;
    postedById: string;
    businessDayId: string | null;
    postedAt: Date;
  },
): Promise<string> {
  const row = await tx.folioLine.create({
    data: {
      folioId: line.folioId,
      kind: "room_charge",
      paymentId: line.paymentId,
      amount: line.amount,
      description: line.description,
      postedById: line.postedById,
      businessDayId: line.businessDayId,
      postedAt: line.postedAt,
    },
    select: { id: true },
  });
  return row.id;
}

/**
 * The checked-in stay in a live room, with its open folio and the guest's
 * surname, or `null` (D18's `moveTo`, D19's check). Read without a lock:
 * the caller locks the booking and the folio, then checks again.
 */
export async function stayInRoom(db: Db | Tx, roomId: string) {
  return db.booking.findFirst({
    where: {
      roomId,
      status: "checked_in",
      room: { removedAt: null },
      folio: { status: "open" },
    },
    select: {
      id: true,
      roomId: true,
      status: true,
      guest: { select: { surname: true } },
      room: { select: { number: true } },
      folio: { select: { id: true } },
    },
  });
}

/** The booking's id for a folio, or `null` when there is no such folio. */
export async function bookingOfFolio(db: Db | Tx, folioId: string): Promise<string | null> {
  const row = await db.folio.findUnique({ where: { id: folioId }, select: { bookingId: true } });
  return row?.bookingId ?? null;
}

/** Whether a booking with this id exists. */
export async function bookingExists(db: Db | Tx, bookingId: string): Promise<boolean> {
  return (await db.booking.count({ where: { id: bookingId } })) > 0;
}
