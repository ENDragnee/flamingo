import { http, HttpResponse } from "msw";
import {
  configureApiClient,
  type CreateRoom,
  type CreateRoomType,
  type InnSettings,
  type Room,
  type RoomType,
  type UpdateInnSettings,
} from "@waldo/api-client";
import { changed, refuse, refuseFields, sameName } from "@/shared/testing/refusals";

export const typeOf = (over: Partial<RoomType> = {}): RoomType => ({
  id: "0199a000-0000-7000-8000-000000000001",
  name: "Deluxe Double",
  maxGuests: 2,
  nightlyRate: 350_000,
  description: "Balcony",
  rooms: 0,
  version: 4,
  ...over,
});

export const TWIN = typeOf({
  id: "0199a000-0000-7000-8000-000000000002",
  name: "Twin",
  nightlyRate: 280_050,
  description: null,
});

export const roomOf = (over: Partial<Room> = {}): Room => ({
  id: "room-104",
  number: "104",
  floor: 1,
  roomType: { id: TWIN.id, name: TWIN.name },
  status: "ready",
  outOfOrderNote: null,
  version: 2,
  ...over,
});

/** The booking that holds a room, as `details.bookings` lists it (EPIC-06/D5). */
export const BOOKING = {
  id: "0199a000-0000-7000-8000-000000000009",
  guestName: "Ahmed Ali",
  checkInDate: "2026-12-12",
  checkOutDate: "2026-12-14",
};

export interface InnState {
  types: RoomType[];
  rooms: Room[];
  settings: InnSettings;
}

const sampleState = (): InnState => ({
  types: [typeOf(), TWIN],
  rooms: [
    roomOf(),
    roomOf({
      id: "room-201",
      number: "201",
      floor: 2,
      roomType: { id: typeOf().id, name: "Deluxe Double" },
      status: "out_of_order",
      outOfOrderNote: "Broken shower",
    }),
  ],
  settings: {
    checkInTime: "14:00",
    checkOutTime: "11:00",
    timezone: "Africa/Addis_Ababa",
    version: 7,
  },
});

/**
 * The inn's room types, rooms and times (EPIC-06/D4 to D6), for component
 * tests. `state` is what is saved, which a test may change as someone else
 * would; `sent` is every write received; `hold` makes the next change of
 * type or removal refused.
 */
export function createRoomsApi(over: Partial<InnState> = {}) {
  configureApiClient("http://localhost/api/v1");
  const state: InnState = { ...sampleState(), ...over };
  const sent: { method: string; body: unknown }[] = [];
  let held: object | null = null;
  let nextId = 1;

  const read = async <T>(request: Request) => {
    const body = (await request.json()) as T;
    sent.push({ method: request.method, body });
    return body;
  };
  const counted = (type: RoomType): RoomType => ({
    ...type,
    rooms: state.rooms.filter(({ roomType }) => roomType.id === type.id).length,
  });
  const nameTaken = (name: string, ownId?: string) =>
    state.types.some((other) => other.id !== ownId && sameName(other.name, name))
      ? refuseFields(422, "validation", "Some fields are not valid", {
          name: "Another room type has this name",
        })
      : null;
  const numberTaken = (number: string, ownId?: string) =>
    state.rooms.some((other) => other.id !== ownId && other.number === number)
      ? refuse(409, "conflict", "Another room has this number", {
          reason: "duplicate_number",
          fields: [{ field: "number", messages: ["Another room has this number"] }],
        })
      : null;
  const named = (id: string) => {
    const type = state.types.find((one) => one.id === id)!;
    return { id, name: type.name };
  };

  const handlers = [
    http.get("*/api/v1/inn/room-types", () =>
      HttpResponse.json({ data: state.types.map(counted) }),
    ),
    http.get("*/api/v1/inn/rooms", () => HttpResponse.json({ data: state.rooms })),
    http.get("*/api/v1/inn/settings", () => HttpResponse.json({ data: state.settings })),

    http.post("*/api/v1/inn/room-types", async ({ request }) => {
      const body = await read<CreateRoomType>(request);
      const refused = nameTaken(body.name);
      if (refused) return refused;
      const type = typeOf({ description: null, ...body, id: `type-new-${nextId++}`, version: 0 });
      state.types = [...state.types, type];
      return HttpResponse.json({ data: type }, { status: 201 });
    }),
    http.patch("*/api/v1/inn/room-types/:id", async ({ params, request }) => {
      const body = await read<CreateRoomType & { version: number }>(request);
      const type = state.types.find(({ id }) => id === params["id"]);
      if (!type) return refuse(404, "not_found", "No such room type");
      if (body.version !== type.version) return changed();
      const refused = nameTaken(body.name, type.id);
      if (refused) return refused;
      const saved = { ...type, description: null, ...body, version: type.version + 1 };
      state.types = state.types.map((other) => (other.id === saved.id ? saved : other));
      return HttpResponse.json({ data: counted(saved) });
    }),

    http.post("*/api/v1/inn/rooms", async ({ request }) => {
      const { roomTypeId, ...body } = await read<CreateRoom>(request);
      const refused = numberTaken(body.number);
      if (refused) return refused;
      const room = roomOf({
        ...body,
        id: `room-new-${nextId++}`,
        roomType: named(roomTypeId),
        version: 0,
      });
      state.rooms = [...state.rooms, room];
      return HttpResponse.json({ data: room }, { status: 201 });
    }),
    http.patch("*/api/v1/inn/rooms/:id", async ({ params, request }) => {
      const { roomTypeId, version, ...body } = await read<CreateRoom & { version: number }>(
        request,
      );
      const room = state.rooms.find(({ id }) => id === params["id"]);
      if (!room) return refuse(404, "not_found", "No such room");
      if (version !== room.version) return changed();
      if (held && roomTypeId !== room.roomType.id) return refuse(409, "conflict", "Held", held);
      const refused = numberTaken(body.number, room.id);
      if (refused) return refused;
      const saved = { ...room, ...body, roomType: named(roomTypeId), version: version + 1 };
      state.rooms = state.rooms.map((other) => (other.id === saved.id ? saved : other));
      return HttpResponse.json({ data: saved });
    }),
    http.delete("*/api/v1/inn/rooms/:id", async ({ params, request }) => {
      const { version } = await read<{ version: number }>(request);
      const room = state.rooms.find(({ id }) => id === params["id"]);
      if (!room) return refuse(404, "not_found", "No such room");
      if (version !== room.version) return changed();
      if (held) return refuse(409, "conflict", "Held", held);
      state.rooms = state.rooms.filter(({ id }) => id !== room.id);
      return HttpResponse.json({ data: room });
    }),

    http.patch("*/api/v1/inn/settings", async ({ request }) => {
      const body = await read<UpdateInnSettings>(request);
      if (body.version !== state.settings.version) return changed();
      state.settings = { ...state.settings, ...body, version: body.version + 1 };
      return HttpResponse.json({ data: state.settings });
    }),
  ];
  return {
    state,
    sent,
    handlers,
    hold: (details: object) => {
      held = details;
    },
  };
}
