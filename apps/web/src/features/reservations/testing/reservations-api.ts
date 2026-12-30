import {
  configureApiClient,
  type Reservation,
  type ReservationListView,
  type TableBoard,
} from "@waldo/api-client";
import { http, HttpResponse } from "msw";

export const ME = { id: "waiter-1", name: "Hana Girma" };
export const ABEL = { id: "waiter-2", name: "Abel Tesfaye" };

const LOUNGE = { id: "section-1", name: "Lounge" };

/** A booking for any table in the Lounge, at 20:00 in Addis Ababa for 2 hours. */
export const booking = (
  guestName: string,
  reservation: Partial<Reservation> = {},
): Reservation => ({
  id: `reservation-${guestName}`,
  guestName,
  partySize: 4,
  startsAt: "2026-12-30T17:00:00.000Z",
  endsAt: "2026-12-30T19:00:00.000Z",
  minutes: 120,
  place: "section",
  section: LOUNGE,
  table: null,
  status: "booked",
  late: false,
  overCapacityOk: false,
  note: null,
  billId: null,
  createdBy: { id: "desk-1", name: "Ruth Assefa" },
  createdAt: "2026-12-29T09:00:00.000Z",
  seatedAt: null,
  endedAt: null,
  version: 0,
  ...reservation,
});

/** What makes a booking one for the table `label`, whose id is "table-V1" for V1. */
export const atTable = (label: string): Partial<Reservation> => ({
  place: "table",
  table: { id: `table-${label}`, label, seats: 4 },
});

interface Lounge {
  lists?: Partial<Record<ReservationListView, Reservation[]>>;
  /** Each table's waiter, by its label. */
  tables?: Record<string, { id: string; name: string } | null>;
}

/** The list's and the table board's routes, for component tests. */
export function createReservationHandlers({ lists = {}, tables = {} }: Lounge = {}) {
  configureApiClient("http://localhost/api/v1");
  const all = { today: [], upcoming: [], past: [], ...lists };
  /** Each read as the API got it: "today", "board". */
  const reads: string[] = [];
  const sections: TableBoard["sections"] = [
    {
      ...LOUNGE,
      tables: Object.entries(tables).map(([label, waiter]) => ({
        id: `table-${label}`,
        label,
        seats: 4,
        waiter,
        bill: null,
        call: null,
      })),
    },
  ];
  return {
    reads,
    /** What others do; this screen has not heard yet. */
    elsewhere: (view: ReservationListView, reservations: Reservation[]) => {
      all[view] = reservations;
    },
    handlers: [
      http.get("*/api/v1/reservations", ({ request }) => {
        const view = new URL(request.url).searchParams.get("view") as ReservationListView;
        reads.push(view);
        return HttpResponse.json({
          data: {
            view,
            reservations: all[view],
            counts: {
              today: all.today.length,
              upcoming: all.upcoming.length,
              past: all.past.length,
            },
          },
        });
      }),
      http.get("*/api/v1/floor", () => {
        reads.push("board");
        return HttpResponse.json({ data: { sections } });
      }),
    ],
  };
}
