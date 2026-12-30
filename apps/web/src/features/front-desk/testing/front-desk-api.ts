import {
  configureApiClient,
  type BoardBooking,
  type BoardRoom,
  type BookingListEntry,
  type BookingListView,
  type BookingWithContact,
  type RoomBoard,
} from "@waldo/api-client";
import { http, HttpResponse } from "msw";
import { refuse } from "@/shared/testing/refusals";

export const ME = "desk-1";
export const DOUBLE = { id: "type-double", name: "Deluxe Double" };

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

interface Inn {
  board?: RoomBoard;
  lists?: Partial<Record<BookingListView, BookingListEntry[]>>;
  /** How many of Past come at once. */
  pageSize?: number;
  booking?: BookingWithContact;
}

/** The board's, the lists' and one booking's routes, for component tests. */
export function createFrontDeskApi(inn: Inn = {}) {
  configureApiClient("http://localhost/api/v1");
  const state = { board: boardOf(), lists: {}, pageSize: 50, ...inn } satisfies Inn;
  /** Each read of a list as the API got it: "past?q=ali&cursor=2". */
  const reads: string[] = [];
  return {
    /** What is saved, which a test may change as someone else would. */
    state,
    reads,
    handlers: [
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
