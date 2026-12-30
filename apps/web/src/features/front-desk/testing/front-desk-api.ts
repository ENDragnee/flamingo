import {
  configureApiClient,
  type Availability,
  type BoardBooking,
  type BoardRoom,
  type BookingListEntry,
  type BookingListView,
  type BookingWithContact,
  type ChangeDeparture,
  type CheckInRoom,
  type CheckIn,
  type CreateBooking,
  type MoveRoom,
  type RoomBoard,
} from "@waldo/api-client";
import { http, HttpResponse } from "msw";
import { changed, refuse } from "@/shared/testing/refusals";

export const ME = "desk-1";
export const DOUBLE = { id: "00000000-0000-4000-8000-00000000d0b1", name: "Deluxe Double" };
export const TWIN = { id: "00000000-0000-4000-8000-0000000072b1", name: "Twin" };

/** A room as a booking names it, with an id the contract takes. */
export const refOf = (number: string) => ({
  id: `00000000-0000-4000-8000-${number.padStart(12, "0")}`,
  number,
});

export const roomOf = (number: string, over: Partial<BoardRoom> = {}): BoardRoom => ({
  id: `room-${number}`,
  number,
  floor: 1,
  roomType: DOUBLE,
  status: "ready",
  outOfOrderNote: null,
  stay: null,
  arrival: null,
  version: 0,
  ...over,
});

type Stay = NonNullable<BoardRoom["stay"]>;

/** What makes a room one with this guest in it, until Friday. */
export const occupiedBy = (guestName: string, over: Partial<Stay> = {}): Partial<BoardRoom> => ({
  status: "occupied",
  stay: {
    bookingId: `booking-${guestName}`,
    guestName,
    checkOutDate: "2027-01-01",
    dueOut: false,
    overdue: false,
    ...over,
  },
});

/** A booking of any Deluxe Double from today, Wednesday 30 December, for two nights. */
export const bookingOf = (guestName: string, over: Partial<BoardBooking> = {}): BoardBooking => ({
  id: `booking-${guestName}`,
  guestName,
  guests: 2,
  roomType: DOUBLE,
  room: null,
  checkInDate: "2026-12-30",
  checkOutDate: "2027-01-01",
  status: "booked",
  late: false,
  notClosed: false,
  dueOut: false,
  overdue: false,
  ...over,
});

export const entryOf = (
  guestName: string,
  over: Partial<BookingListEntry> = {},
): BookingListEntry => ({
  ...bookingOf(guestName),
  phone: "+251911700800",
  balance: null,
  endedAt: null,
  ...over,
});

export const boardOf = (over: Partial<RoomBoard> = {}): RoomBoard => ({
  today: "2026-12-30",
  currentNight: "2026-12-30",
  checkInTime: "14:00",
  checkOutTime: "11:00",
  counts: {
    inHouse: 0,
    arrivals: 0,
    dueOut: 0,
    needsCleaning: 0,
    outOfOrder: 0,
    vacantReady: 0,
  },
  rooms: [],
  arrivals: [],
  departures: [],
  overbooked: [],
  ...over,
});

export const detailsOf = (over: Partial<BookingWithContact> = {}): BookingWithContact => ({
  id: "booking-1",
  guest: {
    id: "guest-1",
    fullName: "Ahmed Ali",
    surname: "Ali",
    phone: "+251911700800",
    idDocumentType: null,
    idNumber: null,
  },
  guests: 2,
  checkInDate: "2026-12-30",
  checkOutDate: "2027-01-01",
  nights: 2,
  roomType: DOUBLE,
  room: null,
  status: "booked",
  note: null,
  folioId: null,
  createdBy: { id: ME, name: "Hana Front Desk" },
  createdAt: "2026-12-29T09:00:00.000Z",
  checkedInAt: null,
  checkedOutAt: null,
  endedAt: null,
  version: 0,
  ...over,
});

type TypeAvailability = Availability["types"][number];

/** Two Deluxe Doubles, 104 ready and 105 not, free on each night of the stay unless `full`. */
export const freeOf = (
  over: Partial<TypeAvailability> & { full?: readonly string[] } = {},
): Omit<TypeAvailability, "nights"> & { full: readonly string[] } => ({
  roomType: DOUBLE,
  maxGuests: 2,
  nightlyRate: 350_000,
  capacity: 2,
  freeRooms: [
    { ...refOf("104"), status: "ready" },
    { ...refOf("105"), status: "dirty" },
  ],
  full: [],
  ...over,
});

/** A room that a booking can be checked in to. */
export const checkInRoomOf = (number: string, over: Partial<CheckInRoom> = {}): CheckInRoom => ({
  ...refOf(number),
  floor: 1,
  status: "ready",
  booked: false,
  ...over,
});

/** One write as the API got it. */
export interface Write {
  /** "POST /inn/bookings". */
  route: string;
  key: string | null;
  body: unknown;
}

/** The API's words for why a booking can't be closed (EPIC-06/D10). */
const CONFLICTS = {
  checked_in: "The guest is checked in",
  not_live: "The booking has ended",
  not_checked_in: "The guest is not checked in",
  not_started: "The guest may still arrive today",
};

const refuseConflict = (reason: keyof typeof CONFLICTS) =>
  refuse(409, "conflict", CONFLICTS[reason], { reason });

const nightsFrom = (from: string, to: string) => {
  const nights: string[] = [];
  for (let at = Date.parse(from); at < Date.parse(to); at += 86_400_000) {
    nights.push(new Date(at).toISOString().slice(0, 10));
  }
  return nights;
};

interface Inn {
  types?: ReturnType<typeof freeOf>[];
  board?: RoomBoard;
  lists?: Partial<Record<BookingListView, BookingListEntry[]>>;
  /** How many of Past come at once. */
  pageSize?: number;
  booking?: BookingWithContact;
  /** The rooms that booking can be checked in to. */
  checkInRooms?: CheckInRoom[];
}

/** The board's, the lists' and one booking's routes, for component tests. */
export function createFrontDeskApi(inn: Inn = {}) {
  configureApiClient("http://localhost/api/v1");
  const state = {
    board: boardOf(),
    lists: {},
    pageSize: 50,
    types: [freeOf()],
    checkInRooms: [checkInRoomOf("104"), checkInRoomOf("105", { status: "dirty" })],
    ...inn,
  } satisfies Inn;
  /** Each read of a list as the API got it: "past?q=ali&cursor=2". */
  const reads: string[] = [];
  const writes: Write[] = [];
  const written = async (request: Request) => {
    const sent = await request.text();
    const body: unknown = sent ? JSON.parse(sent) : null;
    const path = new URL(request.url).pathname.replace("/api/v1", "");
    writes.push({
      route: `${request.method} ${path}`,
      key: request.headers.get("idempotency-key"),
      body,
    });
    return body;
  };
  /** The booking as saved from what was sent. */
  const save = (id: string, sent: CreateBooking & { version?: number }): BookingWithContact => {
    const { fullName, surname, phone, roomId, note, version, ...rest } = sent;
    const room = state.types.flatMap(({ freeRooms }) => freeRooms).find((one) => one.id === roomId);
    const saved = detailsOf({
      ...(state as Inn).booking,
      id,
      guest: { ...((state as Inn).booking ?? detailsOf()).guest, fullName, surname, phone },
      guests: rest.guests,
      checkInDate: rest.checkInDate,
      checkOutDate: rest.checkOutDate,
      room: room ? { id: room.id, number: room.number } : null,
      note: note ?? null,
      version: version === undefined ? 0 : version + 1,
    });
    (state as Inn).booking = saved;
    return saved;
  };
  /** Changes a checked-in stay, or refuses as the API does. */
  const changeStay = (version: number, change: (booking: BookingWithContact) => object) => {
    const booking = (state as Inn).booking!;
    if (booking.status === "booked") return refuseConflict("not_checked_in");
    if (booking.status !== "checked_in") return refuseConflict("not_live");
    if (version !== booking.version) return changed();
    const saved = { ...booking, ...change(booking), version: version + 1 };
    (state as Inn).booking = saved;
    return HttpResponse.json({ data: saved });
  };
  /** Ends a booking that is still booked, or refuses as the API does. */
  const end = async (request: Request, status: "cancelled" | "no_show") => {
    await written(request);
    const booking = (state as Inn).booking!;
    if (booking.status === "checked_in") return refuseConflict("checked_in");
    if (booking.status !== "booked") return refuseConflict("not_live");
    if (status === "no_show" && state.board.today <= booking.checkInDate) {
      return refuseConflict("not_started");
    }
    const ended = { ...booking, status, endedAt: "2026-12-30T09:00:00.000Z" };
    (state as Inn).booking = ended;
    return HttpResponse.json({ data: ended });
  };
  return {
    /** What is saved, which a test may change as someone else would. */
    state,
    reads,
    writes,
    handlers: [
      http.get("*/api/v1/inn/availability", ({ request }) => {
        const { searchParams } = new URL(request.url);
        const [from, to] = [searchParams.get("from")!, searchParams.get("to")!];
        const types = state.types.map(({ full, ...type }) => ({
          ...type,
          nights: nightsFrom(from, to).map((date) => ({
            date,
            free: full.includes(date) ? 0 : type.capacity,
          })),
        }));
        return HttpResponse.json({ data: { from, to, types } });
      }),
      http.post("*/api/v1/inn/bookings", async ({ request }) =>
        HttpResponse.json(
          { data: save("booking-new", (await written(request)) as CreateBooking) },
          { status: 201 },
        ),
      ),
      http.patch("*/api/v1/inn/bookings/:id", async ({ request, params }) => {
        const body = (await written(request)) as CreateBooking & { version: number };
        if (body.version !== (state as Inn).booking?.version) return changed();
        return HttpResponse.json({ data: save(String(params["id"]), body) });
      }),
      http.get("*/api/v1/inn/bookings/:id/rooms", () => {
        const status = (state as Inn).booking?.status;
        if (status === "booked") return HttpResponse.json({ data: state.checkInRooms });
        return refuseConflict(status === "checked_in" ? "checked_in" : "not_live");
      }),
      http.post("*/api/v1/inn/bookings/:id/check-in", async ({ request }) => {
        const { roomId, idDocumentType, idNumber, version } = (await written(request)) as CheckIn;
        const number = String(Number(roomId.slice(-12)));
        const before = detailsOf((state as Inn).booking);
        if (before.status === "checked_in") return refuseConflict("checked_in");
        if (before.status !== "booked") return refuseConflict("not_live");
        if (version !== before.version) return changed();
        const { currentNight } = state.board;
        const booking = detailsOf({
          ...before,
          guest: { ...before.guest, idDocumentType, idNumber },
          // A late arrival starts on the night in progress (EPIC-06/D11).
          checkInDate: currentNight > before.checkInDate ? currentNight : before.checkInDate,
          status: "checked_in",
          room: { id: roomId, number },
        });
        (state as Inn).booking = booking;
        return HttpResponse.json({ data: { booking, folio: {} } });
      }),
      http.post("*/api/v1/inn/bookings/:id/departure", async ({ request }) => {
        const { version, checkOutDate } = (await written(request)) as ChangeDeparture;
        return changeStay(version, () => ({ checkOutDate }));
      }),
      http.post("*/api/v1/inn/bookings/:id/move", async ({ request }) => {
        const { version, roomId, rate, checkOutDate } = (await written(request)) as MoveRoom;
        const type = state.types.find(({ freeRooms }) => freeRooms.some(({ id }) => id === roomId));
        return changeStay(version, (booking) => ({
          room: { id: roomId, number: String(Number(roomId.slice(-12))) },
          roomType: (rate === "new" && type?.roomType) || booking.roomType,
          checkOutDate: checkOutDate ?? booking.checkOutDate,
        }));
      }),
      http.post("*/api/v1/inn/bookings/:id/cancel", ({ request }) => end(request, "cancelled")),
      http.post("*/api/v1/inn/bookings/:id/no-show", ({ request }) => end(request, "no_show")),
      http.get("*/api/v1/inn/board", () => HttpResponse.json({ data: state.board })),
      http.get("*/api/v1/inn/bookings", ({ request }) => {
        const { searchParams } = new URL(request.url);
        const view = searchParams.get("view") as BookingListView;
        searchParams.delete("view");
        reads.push([view, searchParams.toString()].filter(Boolean).join("?"));
        const q = searchParams.get("q")?.toLowerCase() ?? "";
        const lists: Inn["lists"] = state.lists;
        const found = (lists?.[view] ?? []).filter(({ guestName }) =>
          guestName.toLowerCase().includes(q),
        );
        const from = Number(searchParams.get("cursor") ?? 0);
        const to = view === "past" ? from + state.pageSize : found.length;
        return HttpResponse.json({
          data: {
            view,
            bookings: found.slice(from, to),
            nextCursor: to < found.length ? String(to) : null,
          },
        });
      }),
      http.get("*/api/v1/inn/bookings/:id", ({ params }) => {
        if (params["id"] === "nonsense") {
          return refuse(422, "validation", "Some fields are not valid");
        }
        const { booking } = state as Inn;
        return booking?.id === params["id"]
          ? HttpResponse.json({ data: booking })
          : refuse(404, "not_found", "No such booking");
      }),
    ],
  };
}
