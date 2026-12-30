import type { CreateReservation, ReservationView } from "@waldo/contracts";
import { createDb } from "@waldo/db";
import { expect } from "vitest";
import { call, dataOf } from "./service-helpers";

/** Booking (FEATURE-0502) requests, in the venue's local date and time. */

/** The venue's time zone in the test database (`VenueSettings` default). */
export const TIME_ZONE = "Africa/Addis_Ababa";

const parts = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

/** The venue's local date ("YYYY-MM-DD") and time ("HH:MM") of `instant`. */
export function localOf(instant: Date): { date: string; time: string } {
  const get = Object.fromEntries(parts.formatToParts(instant).map((p) => [p.type, p.value]));
  return {
    date: `${get.year}-${get.month}-${get.day}`,
    time: `${get.hour}:${get.minute}`,
  };
}

/** The venue's local date `days` from today. */
export const localDate = (days: number) => localOf(new Date(Date.now() + days * 86_400_000)).date;

/** The instant of `time` on `date` in Addis Ababa (UTC+3, no daylight saving). */
export const addisInstant = (date: string, time: string) =>
  new Date(`${date}T${time}:00+03:00`).toISOString();

export const book = (body: Partial<CreateReservation>, cookie: string, key?: string) =>
  call(
    "POST",
    "/api/v1/reservations",
    cookie,
    { guestName: "Saba", phone: "0911234567", partySize: 2, ...body },
    key,
  );

/** Books through the API and expects it saved. */
export async function booked(
  body: Partial<CreateReservation>,
  cookie: string,
): Promise<ReservationView> {
  const response = await book(body, cookie);
  expect(response.status).toBe(201);
  return dataOf<ReservationView>(response);
}

/** The form's whole body for a change, from a reservation as the API answered it. */
export function changeOf(
  view: ReservationView,
  change: Record<string, unknown>,
  phone = "0911234567",
): Record<string, unknown> {
  const { date, time } = localOf(new Date(view.startsAt));
  return {
    guestName: view.guestName,
    phone,
    partySize: view.partySize,
    date,
    time,
    minutes: view.minutes,
    ...(view.place === "table" ? { tableId: view.table!.id } : { sectionId: view.section.id }),
    version: view.version,
    ...change,
  };
}

export const change = (id: string, body: Record<string, unknown>, cookie: string) =>
  call("PATCH", `/api/v1/reservations/${id}`, cookie, body);

/**
 * Two requests that want one table, reaching the database together. While
 * they start, no reservation can be written (reads go on), so each stops at
 * its first lock; once both wait they are let go in the same moment.
 *
 * `pastTheCheck` is how many had passed the overlap check and stood at their
 * write. It must be 1: the other waits for the table's row. When both pass,
 * they may wait on each other at `reservation_no_overlap`, which Postgres
 * ends as a deadlock (P2034, a 500) or not, by chance.
 *
 * The app's pool here has two connections, so this holds its own.
 */
export async function lettingGoTogether(
  start: () => [Promise<Response>, Promise<Response>],
): Promise<{ answers: [Response, Response]; pastTheCheck: number }> {
  const gate = createDb({ url: process.env.DATABASE_URL!, poolMax: 1 });
  try {
    let answers: Promise<[Response, Response]> | undefined;
    const pastTheCheck = await gate.$transaction(
      async (tx) => {
        await tx.$executeRaw`LOCK TABLE "Reservation" IN SHARE MODE`;
        answers = Promise.all(start());
        let waiting = { all: 0, writing: 0 };
        await expect
          .poll(
            async () => {
              const [row] = await tx.$queryRaw<[typeof waiting]>`
                SELECT count(DISTINCT pid)::int AS "all",
                  (count(*) FILTER (WHERE relation = '"Reservation"'::regclass
                    AND locktype = 'relation'))::int AS "writing"
                FROM pg_locks
                WHERE NOT granted AND pid IN (
                  SELECT pid FROM pg_stat_get_activity(NULL)
                  WHERE datid = (SELECT oid FROM pg_database WHERE datname = current_database())
                )`;
              waiting = row;
              return row.all;
            },
            { interval: 20 },
          )
          .toBe(2);
        return waiting.writing;
      },
      { timeout: 20_000 },
    );
    return { answers: await answers!, pastTheCheck };
  } finally {
    await gate.$disconnect();
  }
}
