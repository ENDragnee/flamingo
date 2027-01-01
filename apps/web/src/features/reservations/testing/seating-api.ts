import type { Reservation, SeatableTable, SeatReservation, StaffMember } from "@waldo/api-client";
import { http, HttpResponse } from "msw";
import { refuse, refuseFields } from "@/shared/testing/refusals";
import { ABEL, createReservationHandlers, ME } from "./reservations-api";

/** The API's words. */
export const DAY_NOT_OPEN = "The day has not been opened yet. Ask the cashier.";
export const HAS_BILL = "That table already has an open bill. Choose another table.";
export const OVERLAP = "L2 is booked for Rahel from 20:00 to 22:00. Choose another table or time.";
export const TOO_LATE =
  "This reservation can be seated from 2 hours before it starts until it ends. A guest who comes later is a walk-in.";
export const ON_SHIFT = "Choose a waiter who is on shift";

/** A free table in the Lounge with 4 seats and no waiter, whose id is "table-L2" for L2. */
export const freeTable = (label: string, table: Partial<SeatableTable> = {}): SeatableTable => ({
  id: `table-${label}`,
  label,
  seats: 4,
  section: { id: "section-1", name: "Lounge" },
  waiter: null,
  booked: false,
  overCapacity: false,
  ...table,
});

const account = (
  { id, name }: { id: string; name: string },
  status: StaffMember["status"] = "active",
  key = "waiter",
): StaffMember => ({
  id,
  name,
  email: `${id}@flamingo.test`,
  role: { key, name: key },
  status,
  mustChangePassword: false,
  version: 0,
});

const STAFF = [
  account(ME),
  account(ABEL),
  account({ id: "waiter-3", name: "Gone Waiter" }, "deactivated"),
  account({ id: "desk-1", name: "Ruth Assefa" }, "active", "front_desk"),
];

export interface SeatingReceived {
  id: string;
  body: SeatReservation;
  key: string | null;
}

/** The list, with the free tables, seating and the staff as the API has them (EPIC-05/D8). */
export function createSeatingHandlers(today: Reservation[], free: SeatableTable[]) {
  const lounge = createReservationHandlers({ lists: { today } });
  const seated: SeatingReceived[] = [];
  let reservations = today;
  let tables = free;
  return {
    seated,
    /** What others do; the screen has not heard yet. */
    nowFree: (next: SeatableTable[]) => {
      tables = next;
    },
    nowToday: (next: Reservation[]) => {
      reservations = next;
      lounge.elsewhere("today", next);
    },
    handlers: [
      http.get("*/api/v1/staff", () => HttpResponse.json({ data: STAFF })),
      http.get("*/api/v1/reservations/:id/tables", ({ params }) =>
        reservations.find(({ id }) => id === params["id"])?.status === "booked"
          ? HttpResponse.json({ data: tables })
          : notBooked(),
      ),
      http.post("*/api/v1/reservations/:id/seat", async ({ params, request }) => {
        const id = String(params["id"]);
        const body = (await request.json()) as SeatReservation;
        seated.push({ id, body, key: request.headers.get("idempotency-key") });
        const reservation = reservations.find((one) => one.id === id)!;
        if (reservation.status !== "booked") return notBooked();
        const table = tables.find((one) => one.id === body.tableId);
        if (!table) return refuse(409, "conflict", HAS_BILL, { reason: "table_has_bill" });
        if (table.overCapacity && !body.confirmOverCapacity) {
          const { partySize } = reservation;
          return refuse(
            409,
            "conflict",
            `${table.label} seats ${table.seats}. Seat ${partySize} there anyway?`,
            { reason: "over_capacity", partySize, seats: table.seats },
          );
        }
        const now: Reservation = {
          ...reservation,
          status: "seated",
          table: { id: table.id, label: table.label, seats: table.seats },
          billId: "bill-1",
        };
        reservations = reservations.map((one) => (one.id === id ? now : one));
        lounge.elsewhere("today", reservations);
        return HttpResponse.json({ data: now });
      }),
      ...lounge.handlers,
    ],
  };
}

const notBooked = () =>
  refuse(409, "conflict", "Only a booked reservation can be seated", { reason: "not_booked" });

/** The next seating is refused this way, once. */
export const refuseNext = (reason: string, message: string) =>
  http.post("*/api/v1/reservations/:id/seat", () => refuse(409, "conflict", message, { reason }), {
    once: true,
  });

/** The next seating is refused for the waiter it names. */
export const refuseWaiter = () =>
  http.post(
    "*/api/v1/reservations/:id/seat",
    () => refuseFields(422, "validation", "Some fields are not valid", { ownerId: ON_SHIFT }),
    { once: true },
  );
