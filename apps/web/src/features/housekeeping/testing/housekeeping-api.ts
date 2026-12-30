import {
  configureApiClient,
  type ChangeRoomStatus,
  type HousekeepingBoard,
  type HousekeepingRoom,
  type RoomStatus,
} from "@waldo/api-client";
import { http, HttpResponse } from "msw";
import { changed, refuse } from "@/shared/testing/refusals";

export const DELUXE = { id: "0199a000-0000-7000-8000-000000000001", name: "Deluxe Double" };

/** A dirty room on floor 1, "room-104" for 104. */
export const roomOf = (number: string, over: Partial<HousekeepingRoom> = {}): HousekeepingRoom => ({
  id: `room-${number}`,
  number,
  floor: 1,
  roomType: DELUXE,
  status: "dirty",
  outOfOrderNote: null,
  arrivalToday: false,
  lastChange: null,
  version: 3,
  ...over,
});

const ORDER: readonly RoomStatus[] = ["dirty", "cleaning", "ready", "out_of_order", "occupied"];

/** The status each step starts from (EPIC-06/D20). */
const FROM: Record<ChangeRoomStatus["to"], readonly RoomStatus[]> = {
  cleaning: ["dirty"],
  ready: ["cleaning"],
  out_of_order: ["ready", "dirty", "cleaning"],
  dirty: ["out_of_order"],
};

/**
 * The housekeeping routes (EPIC-06/D20), for component tests. `state` is what
 * is saved, which a test may change as someone else would; `sent` is every
 * step received; `reads` counts the times the board was read.
 */
export function createHousekeepingApi(
  rooms: readonly HousekeepingRoom[],
  waiting: HousekeepingBoard["waiting"] = [],
) {
  configureApiClient("http://localhost/api/v1");
  const state = { rooms: [...rooms], reads: 0 };
  const sent: { id: string; body: ChangeRoomStatus }[] = [];

  /** Someone else changes the room; this screen has not heard yet. */
  const elsewhere = (id: string, change: Partial<HousekeepingRoom>) => {
    state.rooms = state.rooms.map((room) =>
      room.id === id ? { ...room, version: room.version + 1, ...change } : room,
    );
  };

  const handlers = [
    http.get("*/api/v1/inn/housekeeping", () => {
      state.reads += 1;
      const groups = ORDER.map((status) => ({
        status,
        rooms: state.rooms.filter((room) => room.status === status),
      }));
      return HttpResponse.json({ data: { today: "2026-12-30", groups, waiting } });
    }),
    http.post<{ id: string }>("*/api/v1/inn/rooms/:id/status", async ({ params, request }) => {
      const body = (await request.json()) as ChangeRoomStatus;
      sent.push({ id: params.id, body });
      const room = state.rooms.find(({ id }) => id === params.id);
      if (!room) return refuse(404, "not_found", "No such room");
      if (room.version !== body.version) return changed();
      if (!FROM[body.to].includes(room.status)) {
        const occupied = body.to === "out_of_order" && room.status === "occupied";
        return refuse(409, "conflict", "Refused by the server", {
          reason: occupied ? "room_occupied" : "not_allowed_now",
          status: room.status,
        });
      }
      elsewhere(room.id, {
        status: body.to,
        outOfOrderNote: body.to === "out_of_order" ? body.note! : null,
        lastChange: { at: new Date().toISOString(), by: "Hana" },
      });
      return HttpResponse.json({ data: state.rooms.find(({ id }) => id === room.id) });
    }),
  ];
  return { state, sent, elsewhere, handlers };
}
