import type { ChargeableRoom } from "@waldo/contracts";
import type { Tx } from "@waldo/db";
import { err, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import {
  chargeableRooms as readChargeableRooms,
  insertRoomChargeLine,
  lockStayInRoom as lockStay,
  roomExists,
} from "../repositories/room-charge";
import { CHARGE_TO_ROOM, folioChanged, innConflict, recordFolio, ROOM_NOT_FOUND } from "./shared";

/**
 * Charge to room, the inn's half (FEATURE-0606, EPIC-06/D19). `billing`'s
 * `chargeToRoom` pays the part and calls the two tx-scoped functions here:
 * `lockStayInRoom` finds and locks the stay, `postRoomCharge` writes its
 * folio line. Neither answers anything about the guest beyond the surname
 * `billing` compares, which never leaves the server.
 */

/**
 * `GET /inn/rooms/chargeable` (`inn.folio.charge`): each room with a
 * checked-in guest and an open folio, as `{ roomId, number }` and nothing
 * about the guest (spec "Room not occupied", "Waiter views a room charge").
 */
export async function chargeableRooms(ctx: Ctx): Promise<Result<ChargeableRoom[], DomainError>> {
  ctx.access.assert(ctx.actor, CHARGE_TO_ROOM);
  const rooms = await readChargeableRooms(ctx.db);
  return ok(rooms.map((room) => ({ roomId: room.id, number: room.number })));
}

/** The stay a room charge goes to, locked; `surname` is for the check only (D19). */
export interface StayInRoom {
  bookingId: string;
  folioId: string;
  roomId: string;
  roomNumber: string;
  guestName: string;
  surname: string;
}

/**
 * Locks the room's `checked_in` booking and its open folio, in D1's order,
 * inside the caller's transaction. A room with no checked-in guest, or whose
 * folio is closed, is `conflict` with `details.reason = "room_not_occupied"`;
 * an id that names no live room is `not_found`.
 */
export async function lockStayInRoom(
  tx: Tx,
  roomId: string,
): Promise<Result<StayInRoom, DomainError>> {
  const stay = await lockStay(tx, roomId);
  if (stay) return ok(stay);
  if (!(await roomExists(tx, roomId))) return err(ROOM_NOT_FOUND);
  return err(innConflict("room_not_occupied"));
}

/** What `postRoomCharge` writes: one line of the part's due plus its tip (D19). */
export interface RoomChargePosting {
  stay: StayInRoom;
  /** The part's `Payment` (`method = room`, `entry = room_charge`), which the line links to. */
  paymentId: string;
  /** Santim: the part's due, without the tip. */
  amount: number;
  /** Santim, the bill owner's (EPIC-04/D4). */
  tip: number;
  /** "T2 · part 1 of 2 · tip 100 ETB". */
  description: string;
  /** The open business day, which the payment is on too. */
  businessDayId: string | null;
  bill: { id: string; label: string; partId: string };
}

/**
 * Posts the room charge to the stay's folio, inside the caller's
 * transaction after `lockStayInRoom`: one `room_charge` line of the due plus
 * the tip, linked to the payment, posted by the actor. Adds `folio.changed`
 * on `frontdesk` (D23) and the `folio.posted` audit entry with the room,
 * the bill, the amount and the tip (D24).
 */
export async function postRoomCharge(
  ctx: Ctx,
  tx: Tx,
  posting: RoomChargePosting,
): Promise<{ lineId: string }> {
  const { stay } = posting;
  const line = await insertRoomChargeLine(tx, {
    folioId: stay.folioId,
    paymentId: posting.paymentId,
    amount: posting.amount + posting.tip,
    description: posting.description,
    postedById: ctx.actor.id,
    businessDayId: posting.businessDayId,
    at: ctx.clock.now(),
  });
  folioChanged(ctx, stay.folioId);
  await recordFolio(
    ctx,
    tx,
    "folio.posted",
    { id: stay.folioId, label: `Room ${stay.roomNumber} · ${stay.guestName}` },
    null,
    {
      lineId: line.id,
      roomId: stay.roomId,
      room: stay.roomNumber,
      bookingId: stay.bookingId,
      billId: posting.bill.id,
      bill: posting.bill.label,
      partId: posting.bill.partId,
      paymentId: posting.paymentId,
      amount: posting.amount,
      tip: posting.tip,
    },
  );
  return { lineId: line.id };
}
