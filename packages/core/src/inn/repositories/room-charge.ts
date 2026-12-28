import type { Db, Tx } from "@waldo/db";
import { lockBooking, lockOpenFolio } from "./records";

/**
 * Charge to room's queries (FEATURE-0606, EPIC-06/D19): the rooms a bill may
 * be charged to, the stay in one room under its locks, and the folio line.
 */

/** A room with a `checked_in` booking whose folio is open, by number. Nothing about the guest. */
export function chargeableRooms(db: Db | Tx): Promise<{ id: string; number: string }[]> {
  return db.room.findMany({
    where: {
      removedAt: null,
      bookings: { some: { status: "checked_in", folio: { status: "open" } } },
    },
    select: { id: true, number: true },
    orderBy: { number: "asc" },
  });
}

/** Whether a live room has this id. */
export async function roomExists(db: Db | Tx, id: string): Promise<boolean> {
  const room = await db.room.findFirst({ where: { id, removedAt: null }, select: { id: true } });
  return room !== null;
}

/** The stay in a room, as charge to room needs it (D19). */
export interface StayInRoomRow {
  bookingId: string;
  folioId: string;
  roomId: string;
  roomNumber: string;
  guestName: string;
  surname: string;
}

/**
 * Locks the room's `checked_in` booking, then its folio (D1's order:
 * bookings before folios), and reads them again under the locks: a check-out
 * or a move that won the race leaves no stay. `null` when the room has no
 * checked-in guest with an open folio.
 */
export async function lockStayInRoom(tx: Tx, roomId: string): Promise<StayInRoomRow | null> {
  const found = await tx.booking.findFirst({
    where: { roomId, status: "checked_in" },
    select: { id: true },
  });
  if (!found) return null;
  const booking = await lockBooking(tx, found.id);
  if (!booking || booking.status !== "checked_in" || booking.roomId !== roomId) return null;
  if (!booking.folio || !booking.room) return null;
  const folio = await lockOpenFolio(tx, booking.folio.id);
  if (!folio.ok) return null;
  return {
    bookingId: booking.id,
    folioId: folio.value.id,
    roomId,
    roomNumber: booking.room.number,
    guestName: booking.guest.fullName,
    surname: booking.guest.surname,
  };
}

/** One `room_charge` line for a bill part's payment (D19). */
export async function insertRoomChargeLine(
  tx: Tx,
  line: {
    folioId: string;
    paymentId: string;
    amount: number;
    description: string;
    postedById: string;
    businessDayId: string | null;
    at: Date;
  },
): Promise<{ id: string }> {
  return tx.folioLine.create({
    data: {
      folioId: line.folioId,
      kind: "room_charge",
      paymentId: line.paymentId,
      amount: line.amount,
      description: line.description,
      postedById: line.postedById,
      businessDayId: line.businessDayId,
      postedAt: line.at,
    },
    select: { id: true },
  });
}
