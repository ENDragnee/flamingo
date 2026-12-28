import type {
  ChangeRoomStatus,
  HousekeepingBoard,
  HousekeepingRoom,
  RoomStatus,
  RoomView,
} from "@waldo/contracts";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { notifier } from "../../staff";
import { RECORD_CHANGED, withTx } from "../../transaction";
import { dateOf, type InnDay } from "../domain/dates";
import { roomReadyTitle } from "../domain/lines";
import { isArriving, nextRoomStatus, type RoomAction } from "../domain/rules";
import { toRoomView } from "../domain/view";
import {
  activeHoldersOf,
  bookedArrivals,
  lastStatusChanges,
  liveRooms,
  type ArrivalRow,
  type HousekeepingRoomRow,
} from "../repositories/housekeeping";
import { lockRoom } from "../repositories/records";
import { setRoomStatus } from "../repositories/room-status";
import {
  CLEAN_ROOMS,
  innConflict,
  innDayOf,
  MANAGE_BOOKINGS,
  OUT_OF_ORDER,
  ROOM_NOT_FOUND,
  roomChanged,
  VIEW_ROOMS,
} from "./shared";

/**
 * Housekeeping (EPIC-06/D20): the cleaning steps, out of order and fixed,
 * the notification that a room is ready for its arrival, and the
 * housekeeping board. `occupied` is entered and left only by check-in,
 * check-out and moves (D11, D13, D15), never here.
 */

/** The step `POST /inn/rooms/{id}/status` asks for by its `to`, and who may take it (D20). */
const STEPS: Record<
  ChangeRoomStatus["to"],
  { action: RoomAction; permission: typeof CLEAN_ROOMS | typeof OUT_OF_ORDER }
> = {
  cleaning: { action: "start_cleaning", permission: CLEAN_ROOMS },
  ready: { action: "finish_cleaning", permission: CLEAN_ROOMS },
  out_of_order: { action: "out_of_order", permission: OUT_OF_ORDER },
  dirty: { action: "fixed", permission: OUT_OF_ORDER },
};

/** Why a step is refused from `status`, the room's current one. */
function stepRefusal(status: RoomStatus, to: ChangeRoomStatus["to"]): DomainError {
  if (to === "out_of_order" && status === "occupied") {
    return innConflict("room_occupied", { status });
  }
  return innConflict("not_allowed_now", { status });
}

/**
 * Changes a room's status (D20): `dirty → cleaning` and `cleaning → ready`
 * with `inn.room.clean`; `ready`, `dirty` or `cleaning` → `out_of_order`
 * with its note, and `out_of_order → dirty` (the note cleared), with
 * `inn.room.out-of-order`. Any other step is `conflict` with
 * `details.reason = "not_allowed_now"`, an occupied room taken out of order
 * `"room_occupied"`. Version-checked (DEC-0020); writes the log row (D2).
 * When the room becomes ready for a `booked` booking arriving now (D3),
 * every active holder of `inn.booking.manage` is told.
 */
export async function changeRoomStatus(
  ctx: Ctx,
  roomId: string,
  input: ChangeRoomStatus,
): Promise<Result<RoomView, DomainError>> {
  const step = STEPS[input.to];
  ctx.access.assert(ctx.actor, step.permission);
  if (!isUuid(roomId)) return err(ROOM_NOT_FOUND);
  const notices = notifier(ctx);

  const result = await withTx(ctx.db, async (tx): Promise<Result<RoomView, DomainError>> => {
    const room = await lockRoom(tx, roomId);
    if (!room || room.removedAt !== null) return err(ROOM_NOT_FOUND);
    if (room.version !== input.version) return err(RECORD_CHANGED);
    const to = nextRoomStatus(room.status, step.action);
    if (to === null) return err(stepRefusal(room.status, input.to));

    const changed = await setRoomStatus(tx, {
      roomId: room.id,
      from: room.status,
      to,
      actorId: ctx.actor.id,
      note: input.note,
      version: input.version,
    });
    if (!changed.ok) return changed;

    if (to === "ready") {
      const { day } = await innDayOf(ctx, tx);
      const arrivals = await bookedArrivals(tx, day, { roomId: room.id });
      const arriving = arrivals.filter((booking) => isArriving(stayFacts(booking), day));
      if (arriving.length > 0) {
        const recipients = await activeHoldersOf(tx, MANAGE_BOOKINGS);
        for (const booking of arriving) {
          for (const { id: recipientId } of recipients) {
            await notices.notify(tx, {
              recipientId,
              kind: "room_ready_for_arrival",
              title: roomReadyTitle(room.number, booking.guest.fullName),
              href: `/bookings/${booking.id}`,
              entityType: "booking",
              entityId: booking.id,
            });
          }
        }
      }
    }

    roomChanged(ctx, room.id);
    return ok(toRoomView(changed.value));
  });
  if (result.ok) await notices.cleared();
  return result;
}

/** The board's groups, in this order (D20). */
export const BOARD_ORDER = ["dirty", "cleaning", "ready", "out_of_order", "occupied"] as const;

/**
 * The housekeeping board (D20), for `inn.room.clean` or `inn.room.view`:
 * every live room grouped by status in `BOARD_ORDER`, those with an
 * arrival today first in each group, then by number; and the arrivals with
 * no room yet, counted per type. No guest name, phone or ID.
 */
export async function housekeepingBoard(ctx: Ctx): Promise<Result<HousekeepingBoard, DomainError>> {
  if (!ctx.access.can(ctx.actor, VIEW_ROOMS)) ctx.access.assert(ctx.actor, CLEAN_ROOMS);
  const { day } = await innDayOf(ctx, ctx.db);
  const rooms = await liveRooms(ctx.db);
  const [changes, arrivals] = await Promise.all([
    lastStatusChanges(
      ctx.db,
      rooms.map((room) => room.id),
    ),
    bookedArrivals(ctx.db, day),
  ]);
  return ok(boardOf(rooms, changes, arrivals, day));
}

/** Puts the board together from its rows (D20); pure. */
export function boardOf(
  rooms: readonly HousekeepingRoomRow[],
  changes: ReadonlyMap<string, { at: Date; by: string }>,
  arrivals: readonly ArrivalRow[],
  day: InnDay,
): HousekeepingBoard {
  const arriving = arrivals.filter((booking) => isArriving(stayFacts(booking), day));
  const arrivalRooms = new Set(arriving.flatMap((booking) => booking.roomId ?? []));

  const views = rooms.map((room): HousekeepingRoom => {
    const change = changes.get(room.id);
    return {
      id: room.id,
      number: room.number,
      floor: room.floor,
      roomType: room.roomType,
      status: room.status,
      outOfOrderNote: room.outOfOrderNote,
      arrivalToday: arrivalRooms.has(room.id),
      lastChange: change ? { at: change.at.toISOString(), by: firstName(change.by) } : null,
      version: room.version,
    };
  });
  const byArrivalThenNumber = (a: HousekeepingRoom, b: HousekeepingRoom) =>
    Number(b.arrivalToday) - Number(a.arrivalToday) ||
    a.number.localeCompare(b.number, undefined, { numeric: true });
  const groups = BOARD_ORDER.map((status) => ({
    status,
    rooms: views.filter((room) => room.status === status).toSorted(byArrivalThenNumber),
  }));

  const waiting = new Map<string, { roomType: { id: string; name: string }; count: number }>();
  for (const booking of arriving) {
    if (booking.roomId !== null) continue;
    const entry = waiting.get(booking.roomType.id) ?? { roomType: booking.roomType, count: 0 };
    entry.count += 1;
    waiting.set(booking.roomType.id, entry);
  }
  return {
    today: day.today,
    groups,
    waiting: [...waiting.values()].toSorted((a, b) =>
      a.roomType.name.localeCompare(b.roomType.name),
    ),
  };
}

function stayFacts(booking: ArrivalRow) {
  return {
    status: "booked" as const,
    checkInDate: dateOf(booking.checkInDate),
    checkOutDate: dateOf(booking.checkOutDate),
  };
}

/** "Hana" of "Hana Girma": the board shows who changed a room by first name (D20). */
function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}
