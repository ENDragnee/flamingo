import type { CreateReservation, ReservationView } from "@waldo/contracts";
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
