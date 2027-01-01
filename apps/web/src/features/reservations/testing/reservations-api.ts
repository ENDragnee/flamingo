import {
  configureApiClient,
  type Reservation,
  type ReservationListView,
  type TableBoard,
} from "@waldo/api-client";
import { http, HttpResponse } from "msw";
import { changed, refuse } from "@/shared/testing/refusals";

export const ME = { id: "waiter-1", name: "Hana Girma" };
export const ABEL = { id: "waiter-2", name: "Abel Tesfaye" };

/** The API's words. */
export const NOT_BOOKED = "Only a booked reservation can be cancelled or marked a no-show";
export const NOT_SEATED = "Only a seated reservation can be marked left without ordering";
export const NOT_STARTED =
  "A reservation can be marked a no-show only once its start time has passed";
export const HAS_ROUNDS =
  "This bill has an order on it, so it cannot be closed as left without ordering";

const VIEWS = ["today", "upcoming", "past"] as const;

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

/** An action as the API got it. */
export interface EndingReceived {
  id: string;
  action: string;
  /** `undefined` for an action that sends no body. */
  body: unknown;
  key: string | null;
}

/** What each action asks of the reservation, and what it makes of it. */
const ENDINGS = {
  cancel: { from: "booked", to: "cancelled" },
  "no-show": { from: "booked", to: "no_show" },
  left: { from: "seated", to: "completed" },
} as const;

/** What the API refuses a booking with. */
export const OVERLAP = "V1 is booked for Saba from 21:00 to 00:00. Choose another table or time.";
export const OVER_CAPACITY = "L2 seats 4. Book it for 6 anyway?";
export const SECTION_FULL = "Lounge looks full then: 6 bookings for 6 tables. Book it anyway?";

/** A new or changed booking as the API got it. */
export interface BookingReceived {
  /** `null` for a new one. */
  id: string | null;
  body: Record<string, unknown>;
  key: string | null;
}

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
  const received: EndingReceived[] = [];
  const saved: BookingReceived[] = [];
  /** What a saved form makes of a reservation. */
  const fromForm = (body: Record<string, unknown>): Partial<Reservation> => {
    const startsAt = new Date(`${String(body["date"])}T${String(body["time"])}:00+03:00`);
    const minutes = (body["minutes"] as number | undefined) ?? 120;
    const tableId = body["tableId"] as string | undefined;
    return {
      guestName: String(body["guestName"]),
      partySize: body["partySize"] as number,
      startsAt: startsAt.toISOString(),
      endsAt: new Date(startsAt.getTime() + minutes * 60_000).toISOString(),
      minutes,
      note: (body["note"] as string | undefined) ?? null,
      ...(tableId ? atTable(tableId.replace("table-", "")) : { place: "section", table: null }),
    };
  };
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
    received,
    saved,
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
      http.post("*/api/v1/reservations", async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        saved.push({ id: null, body, key: request.headers.get("idempotency-key") });
        const made = booking(String(body["guestName"]), fromForm(body));
        all.today = [...all.today, made];
        return HttpResponse.json({ data: made }, { status: 201 });
      }),
      http.patch("*/api/v1/reservations/:id", async ({ request, params }) => {
        const id = String(params["id"]);
        const body = (await request.json()) as Record<string, unknown>;
        saved.push({ id, body, key: request.headers.get("idempotency-key") });
        const before = Object.values(all)
          .flat()
          .find((one) => one.id === id);
        if (!before) return refuse(404, "not_found", "No such reservation");
        if (before.version !== body["version"]) return changed();
        const after: Reservation = {
          ...before,
          ...fromForm(body),
          phone: String(body["phone"]),
          version: before.version + 1,
        };
        for (const view of VIEWS) all[view] = all[view].map((one) => (one.id === id ? after : one));
        return HttpResponse.json({ data: after });
      }),
      http.get("*/api/v1/lounge/settings", () =>
        HttpResponse.json({ data: { reservationDefaultMinutes: 120, version: 1 } }),
      ),
      http.post("*/api/v1/reservations/:id/:action", async ({ request, params }) => {
        const id = String(params["id"]);
        const action = String(params["action"]) as keyof typeof ENDINGS;
        const text = await request.text();
        received.push({
          id,
          action,
          body: text ? JSON.parse(text) : undefined,
          key: request.headers.get("idempotency-key"),
        });
        const reservation = Object.values(all)
          .flat()
          .find((one) => one.id === id);
        if (!reservation) return refuse(404, "not_found", "No such reservation");
        const { from, to } = ENDINGS[action];
        if (reservation.status !== from) {
          return from === "booked"
            ? refuse(409, "conflict", NOT_BOOKED, { reason: "not_booked" })
            : refuse(409, "conflict", NOT_SEATED);
        }
        const ended = { ...reservation, status: to };
        for (const view of VIEWS) all[view] = all[view].map((one) => (one.id === id ? ended : one));
        return HttpResponse.json({ data: ended });
      }),
      http.get("*/api/v1/floor", () => {
        reads.push("board");
        return HttpResponse.json({ data: { sections } });
      }),
    ],
  };
}
