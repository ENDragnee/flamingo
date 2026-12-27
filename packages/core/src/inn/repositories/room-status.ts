import type { RoomStatus } from "@waldo/contracts";
import { conditionalUpdate, type RecordChanged, type Tx } from "@waldo/db";
import { ok, type Result } from "@waldo/shared";
import { findRoom, type RoomRow } from "./records";

/**
 * Changes a room's status and writes its `RoomStatusLog` row, in the
 * caller's transaction (EPIC-06/D2, D20). The update is conditional on
 * `from` (and on `version` when given), so of two staff acting on one room
 * the second gets `record_changed` and nothing is logged twice. Entering
 * `out_of_order` sets the note; leaving it clears it (`room_ooo_note`).
 */
export async function setRoomStatus(
  tx: Tx,
  change: {
    roomId: string;
    from: RoomStatus;
    to: RoomStatus;
    actorId: string;
    note?: string | null | undefined;
    version?: number | undefined;
  },
): Promise<Result<RoomRow, RecordChanged>> {
  const note = change.to === "out_of_order" ? (change.note ?? null) : null;
  const updated = await conditionalUpdate(tx.room, {
    where: {
      id: change.roomId,
      status: change.from,
      removedAt: null,
      ...(change.version === undefined ? {} : { version: change.version }),
    },
    data: { status: change.to, outOfOrderNote: note, version: { increment: 1 } },
  });
  if (!updated.ok) return updated;
  await tx.roomStatusLog.create({
    data: {
      roomId: change.roomId,
      from: change.from,
      to: change.to,
      note: change.note ?? null,
      actorId: change.actorId,
    },
  });
  const room = await findRoom(tx, change.roomId);
  if (!room) throw new Error(`Room ${change.roomId} vanished inside its own transaction`);
  return ok(room);
}
