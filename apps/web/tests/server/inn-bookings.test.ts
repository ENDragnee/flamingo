import type {
  AvailabilityView,
  BookingWithContactView,
  CreateBooking,
  RealtimeEvent,
  RealtimeTopic,
} from "@waldo/contracts";
import { newId } from "@waldo/shared";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { clock } from "@/server/clock";
import { db } from "@/server/db";
import { realtime } from "@/server/realtime";
import { auditEntries, signedInStaff } from "./helpers";
import { call, dataOf, errorOf } from "./service-helpers";

/**
 * Bookings (FEATURE-0603, tasks 3.1 to 3.5; room-bookings spec "Create a
 * booking", "Change a booking", "Availability", "Cancel and no-show";
 * EPIC-06/D3, D7 to D10, D23, D24) through the mounted `/api` route against
 * a real database, with a fixed clock. Room types and rooms are FEATURE-0602's
 * routes and check-in is FEATURE-0604's, so those rows are written straight
 * to the database in the state each test needs.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

/** 10 December 2027, 15:00 in Addis Ababa: today and the night in progress are both the 10th. */
const AFTERNOON = new Date("2027-12-10T15:00:00+03:00");
let now = AFTERNOON;
beforeEach(() => {
  now = AFTERNOON;
  vi.spyOn(clock, "now").mockImplementation(() => now);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const desk = await signedInStaff("front_desk", "inn-book-desk@example.et");
const desk2 = await signedInStaff("front_desk", "inn-book-desk2@example.et");
const waiter = await signedInStaff("waiter", "inn-book-waiter@example.et");
const housekeeping = await signedInStaff("housekeeping", "inn-book-hk@example.et");

const heard: [RealtimeTopic, RealtimeEvent][] = [];
realtime.memory!.subscribe(["frontdesk", "housekeeping"], (topic, event) =>
  heard.push([topic, event]),
);
beforeEach(() => {
  heard.length = 0;
});

let types = 0;
let rooms = 0;
/** A fresh room type with `count` ready rooms, so each test owns its counts. */
async function roomType(count: number, maxGuests = 2, name = "Deluxe Double") {
  const type = await db.roomType.create({
    data: { name: `${name} ${++types}`, maxGuests, nightlyRate: 360_000 },
  });
  const made = [];
  for (let i = 0; i < count; i++) {
    made.push(
      await db.room.create({
        data: { number: `R${++rooms}`, floor: 2, roomTypeId: type.id },
      }),
    );
  }
  return { type, rooms: made };
}

const guest = {
  fullName: "Yonas Kebede",
  surname: "Kebede",
  phone: "0911234567",
  guests: 2,
};

const book = (body: Partial<CreateBooking>, cookie = desk.cookie, key?: string) =>
  call("POST", "/api/v1/inn/bookings", cookie, { ...guest, ...body }, key);

async function booked(body: Partial<CreateBooking>, cookie = desk.cookie) {
  const response = await book(body, cookie);
  expect(response.status).toBe(201);
  return dataOf<BookingWithContactView>(response);
}

/** The form's whole body for a change, from a booking as the API answered it. */
function changeOf(view: BookingWithContactView, change: Record<string, unknown> = {}) {
  return {
    fullName: view.guest.fullName,
    surname: view.guest.surname,
    phone: view.guest.phone,
    guests: view.guests,
    checkInDate: view.checkInDate,
    checkOutDate: view.checkOutDate,
    ...(view.room ? { roomId: view.room.id } : { roomTypeId: view.roomType.id }),
    ...(view.note === null ? {} : { note: view.note }),
    version: view.version,
    ...change,
  };
}

const change = (id: string, body: Record<string, unknown>, cookie = desk.cookie) =>
  call("PATCH", `/api/v1/inn/bookings/${id}`, cookie, body);

/** A booking written straight to the database, as check-in (FEATURE-0604) would leave it. */
async function stored(data: {
  roomTypeId: string;
  roomId?: string | null;
  checkInDate: string;
  checkOutDate: string;
  status?: "booked" | "checked_in";
}) {
  const g = await db.guest.create({
    data: { fullName: "Selam Haile", surname: "Haile", phone: "0911000000" },
  });
  const checkedIn = data.status === "checked_in";
  return db.booking.create({
    data: {
      id: newId(),
      guestId: g.id,
      roomTypeId: data.roomTypeId,
      roomId: data.roomId ?? null,
      guests: 1,
      checkInDate: new Date(`${data.checkInDate}T00:00:00Z`),
      checkOutDate: new Date(`${data.checkOutDate}T00:00:00Z`),
      status: data.status ?? "booked",
      createdById: desk.id,
      ...(checkedIn && { checkedInAt: now, checkedInById: desk.id }),
    },
  });
}

describe("Create a booking", () => {
  it("Book by room type: a booking for 2 nights is saved with no room yet assigned", async () => {
    const { type } = await roomType(2);
    const response = await book(
      { roomTypeId: type.id, checkInDate: "2027-12-12", checkOutDate: "2027-12-14", note: "Late" },
      desk.cookie,
    );
    expect(response.status).toBe(201);
    const view = await dataOf<BookingWithContactView>(response);
    expect(view).toMatchObject({
      guest: { fullName: "Yonas Kebede", surname: "Kebede", phone: "0911234567" },
      guests: 2,
      checkInDate: "2027-12-12",
      checkOutDate: "2027-12-14",
      nights: 2,
      roomType: { id: type.id, name: type.name },
      room: null,
      status: "booked",
      note: "Late",
      folioId: null,
      createdBy: { id: desk.id },
      version: 0,
    });

    const [entry] = await auditEntries("booking.created", desk.id);
    expect(entry).toMatchObject({
      entityType: "booking",
      entityId: view.id,
      before: null,
      after: {
        status: "booked",
        fullName: "Yonas Kebede",
        phone: "0911234567",
        checkInDate: "2027-12-12",
        roomType: type.name,
        room: null,
      },
    });
    expect(heard).toContainEqual(["frontdesk", { type: "booking.changed", id: view.id }]);
    expect(heard).toContainEqual(["housekeeping", { type: "booking.changed", id: view.id }]);
  });

  it("Book a specific room: saved with the room and the room's type", async () => {
    const {
      type,
      rooms: [room],
    } = await roomType(1);
    const view = await booked({
      roomId: room!.id,
      checkInDate: "2027-12-12",
      checkOutDate: "2027-12-14",
    });
    expect(view).toMatchObject({
      nights: 2,
      room: { id: room!.id, number: room!.number },
      roomType: { id: type.id },
    });
  });

  it("Too many guests: refused with the number of guests named", async () => {
    const { type } = await roomType(1, 2);
    const response = await book({
      roomTypeId: type.id,
      guests: 3,
      checkInDate: "2027-12-12",
      checkOutDate: "2027-12-14",
    });
    expect(response.status).toBe(422);
    const error = await errorOf(response);
    expect(error).toMatchObject({ code: "validation", details: { fields: [{ field: "guests" }] } });
  });

  it("Dates the wrong way round, or a check-in date already past: the date is named", async () => {
    const { type } = await roomType(1);
    const reversed = await book({
      roomTypeId: type.id,
      checkInDate: "2027-12-14",
      checkOutDate: "2027-12-14",
    });
    expect(reversed.status).toBe(422);
    expect(JSON.stringify(await errorOf(reversed))).toContain("checkOutDate");

    const past = await book({
      roomTypeId: type.id,
      checkInDate: "2027-12-09",
      checkOutDate: "2027-12-11",
    });
    expect(past.status).toBe(422);
    expect(await errorOf(past)).toMatchObject({
      details: { fields: [{ field: "checkInDate" }] },
    });

    const tooFar = await book({
      roomTypeId: type.id,
      checkInDate: "2028-12-11",
      checkOutDate: "2028-12-12",
    });
    expect(tooFar.status).toBe(422);
  });

  it("books the night in progress at 02:00, as a walk-in", async () => {
    now = new Date("2027-12-11T02:00:00+03:00");
    const { type } = await roomType(1);
    const view = await booked({
      roomTypeId: type.id,
      checkInDate: "2027-12-10",
      checkOutDate: "2027-12-11",
    });
    expect(view.checkInDate).toBe("2027-12-10");
  });

  it("refuses an unknown room type or a removed room", async () => {
    const {
      rooms: [room],
    } = await roomType(1);
    await db.room.update({ where: { id: room!.id }, data: { removedAt: new Date() } });
    const removed = await book({
      roomId: room!.id,
      checkInDate: "2027-12-12",
      checkOutDate: "2027-12-13",
    });
    expect(removed.status).toBe(422);
    const unknown = await book({
      roomTypeId: newId(),
      checkInDate: "2027-12-12",
      checkOutDate: "2027-12-13",
    });
    expect(unknown.status).toBe(422);
  });

  it("Not allowed: a waiter or housekeeping is refused", async () => {
    const { type } = await roomType(1);
    const body = { roomTypeId: type.id, checkInDate: "2027-12-12", checkOutDate: "2027-12-13" };
    expect((await book(body, waiter.cookie)).status).toBe(403);
    expect((await book(body, housekeeping.cookie)).status).toBe(403);
  });
});

describe("Availability", () => {
  it("Fully booked type: refused with the clashing night", async () => {
    const { type } = await roomType(1);
    await booked({ roomTypeId: type.id, checkInDate: "2027-12-13", checkOutDate: "2027-12-14" });
    const response = await book({
      roomTypeId: type.id,
      checkInDate: "2027-12-12",
      checkOutDate: "2027-12-14",
    });
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      code: "conflict",
      message: `Every ${type.name} is booked on 13 Dec`,
      details: { reason: "no_room_free", nights: ["2027-12-13"] },
    });
  });

  it("counts a room booking in its room's type", async () => {
    const {
      type,
      rooms: [room],
    } = await roomType(1);
    await booked({ roomId: room!.id, checkInDate: "2027-12-12", checkOutDate: "2027-12-13" });
    const response = await book({
      roomTypeId: type.id,
      checkInDate: "2027-12-12",
      checkOutDate: "2027-12-13",
    });
    expect(response.status).toBe(409);
  });

  it("Room already booked: refused with the clashing booking's dates", async () => {
    const {
      rooms: [room],
    } = await roomType(2);
    const first = await booked({
      roomId: room!.id,
      checkInDate: "2027-12-13",
      checkOutDate: "2027-12-15",
    });
    const response = await book({
      roomId: room!.id,
      checkInDate: "2027-12-12",
      checkOutDate: "2027-12-14",
    });
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      details: {
        reason: "room_booked",
        clash: {
          id: first.id,
          guestName: "Yonas Kebede",
          checkInDate: "2027-12-13",
          checkOutDate: "2027-12-15",
        },
      },
    });
  });

  it("Back to back: 12 to 14 and 14 to 16 in one room are both saved", async () => {
    const {
      rooms: [room],
    } = await roomType(1);
    await booked({ roomId: room!.id, checkInDate: "2027-12-12", checkOutDate: "2027-12-14" });
    const second = await booked({
      roomId: room!.id,
      checkInDate: "2027-12-14",
      checkOutDate: "2027-12-16",
    });
    expect(second).toMatchObject({ status: "booked", room: { id: room!.id } });
  });

  it("Room out of order: refused with the room's note", async () => {
    const {
      rooms: [room],
    } = await roomType(2);
    await db.room.update({
      where: { id: room!.id },
      data: { status: "out_of_order", outOfOrderNote: "Plumbing: shower is leaking" },
    });
    const response = await book({
      roomId: room!.id,
      checkInDate: "2027-12-12",
      checkOutDate: "2027-12-14",
    });
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      details: { reason: "room_out_of_order", note: "Plumbing: shower is leaking" },
    });
  });

  it("Two staff at once: one booking is saved, the other refused with the clashing night", async () => {
    const { type } = await roomType(1);
    const body = { roomTypeId: type.id, checkInDate: "2027-12-13", checkOutDate: "2027-12-14" };
    const answers = await Promise.all([book(body, desk.cookie), book(body, desk2.cookie)]);
    expect([...answers.map((r) => r.status)].sort((a, b) => a - b)).toEqual([201, 409]);
    const refused = answers.find((r) => r.status === 409)!;
    expect(await errorOf(refused)).toMatchObject({
      details: { reason: "no_room_free", nights: ["2027-12-13"] },
    });
    expect(await db.booking.count({ where: { roomTypeId: type.id } })).toBe(1);
  });

  it("Two staff book one room at once: one is saved, the other told the clash", async () => {
    const {
      rooms: [room],
    } = await roomType(2);
    const body = { roomId: room!.id, checkInDate: "2027-12-13", checkOutDate: "2027-12-15" };
    const answers = await Promise.all([book(body, desk.cookie), book(body, desk2.cookie)]);
    expect([...answers.map((r) => r.status)].sort((a, b) => a - b)).toEqual([201, 409]);
    const refused = answers.find((r) => r.status === 409)!;
    expect(await errorOf(refused)).toMatchObject({ details: { reason: "room_booked" } });
  });

  it("GET /inn/availability: free rooms per night and for the range, out of order not counted", async () => {
    const { type, rooms: made } = await roomType(3);
    const [a, b, c] = made as [(typeof made)[0], (typeof made)[0], (typeof made)[0]];
    await db.room.update({
      where: { id: c.id },
      data: { status: "out_of_order", outOfOrderNote: "Broken window" },
    });
    await booked({ roomId: a.id, checkInDate: "2027-12-13", checkOutDate: "2027-12-14" });
    const response = await call(
      "GET",
      `/api/v1/inn/availability?from=2027-12-12&to=2027-12-14&roomTypeId=${type.id}`,
      desk.cookie,
    );
    expect(response.status).toBe(200);
    const view = await dataOf<AvailabilityView>(response);
    expect(view).toEqual({
      from: "2027-12-12",
      to: "2027-12-14",
      types: [
        {
          roomType: { id: type.id, name: type.name },
          maxGuests: 2,
          nightlyRate: 360_000,
          capacity: 2,
          nights: [
            { date: "2027-12-12", free: 2 },
            { date: "2027-12-13", free: 1 },
          ],
          freeRooms: [{ id: b.id, number: b.number, status: "ready" }],
        },
      ],
    });

    const housekept = await call(
      "GET",
      "/api/v1/inn/availability?from=2027-12-12&to=2027-12-14",
      housekeeping.cookie,
    );
    expect(housekept.status).toBe(403);
    const reversed = await call(
      "GET",
      "/api/v1/inn/availability?from=2027-12-14&to=2027-12-12",
      desk.cookie,
    );
    expect(reversed.status).toBe(422);
  });
});

describe("Change a booking", () => {
  it("Move to dates that are full: refused with the night, and the booking keeps its dates", async () => {
    const { type } = await roomType(1);
    await booked({ roomTypeId: type.id, checkInDate: "2027-12-20", checkOutDate: "2027-12-21" });
    const mine = await booked({
      roomTypeId: type.id,
      checkInDate: "2027-12-12",
      checkOutDate: "2027-12-14",
    });
    const response = await change(
      mine.id,
      changeOf(mine, { checkInDate: "2027-12-19", checkOutDate: "2027-12-21" }),
    );
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      details: { reason: "no_room_free", nights: ["2027-12-20"] },
    });
    const kept = await db.booking.findUniqueOrThrow({ where: { id: mine.id } });
    expect(kept.checkInDate.toISOString().slice(0, 10)).toBe("2027-12-12");
  });

  it("does not count the booking itself, and audits the fields before and after", async () => {
    const {
      type,
      rooms: [room],
    } = await roomType(1);
    const mine = await booked({
      roomTypeId: type.id,
      checkInDate: "2027-12-12",
      checkOutDate: "2027-12-14",
    });
    const response = await change(
      mine.id,
      changeOf(mine, {
        roomTypeId: undefined,
        roomId: room!.id,
        checkOutDate: "2027-12-15",
        fullName: "Yonas Kebede Alemu",
        phone: "+251922334455",
      }),
    );
    expect(response.status).toBe(200);
    const view = await dataOf<BookingWithContactView>(response);
    expect(view).toMatchObject({
      checkOutDate: "2027-12-15",
      nights: 3,
      room: { id: room!.id },
      guest: { fullName: "Yonas Kebede Alemu", phone: "+251922334455" },
      version: 1,
    });
    const entries = await auditEntries("booking.changed", desk.id);
    expect(entries.find((e) => e.entityId === mine.id)).toMatchObject({
      before: { checkOutDate: "2027-12-14", room: null, fullName: "Yonas Kebede" },
      after: { checkOutDate: "2027-12-15", room: room!.number, fullName: "Yonas Kebede Alemu" },
    });
    expect(heard).toContainEqual(["frontdesk", { type: "booking.changed", id: mine.id }]);
  });

  it("Changed by someone else: one change is saved and the other told the booking changed", async () => {
    const { type } = await roomType(2);
    const mine = await booked({
      roomTypeId: type.id,
      checkInDate: "2027-12-12",
      checkOutDate: "2027-12-14",
    });
    const first = await change(mine.id, changeOf(mine, { fullName: "Yonas K." }));
    expect(first.status).toBe(200);
    const second = await change(mine.id, changeOf(mine, { fullName: "Yonas B." }), desk2.cookie);
    expect(second.status).toBe(409);
    expect(await errorOf(second)).toMatchObject({ code: "record_changed" });
  });

  it("a checked-in booking's dates are refused with checked_in; its guest's details and ID change", async () => {
    const {
      type,
      rooms: [room],
    } = await roomType(1);
    const row = await stored({
      roomTypeId: type.id,
      roomId: room!.id,
      checkInDate: "2027-12-10",
      checkOutDate: "2027-12-12",
      status: "checked_in",
    });
    const view = await dataOf<BookingWithContactView>(
      await call("GET", `/api/v1/inn/bookings/${row.id}`, desk.cookie),
    );
    const dates = await change(row.id, changeOf(view, { checkOutDate: "2027-12-13" }));
    expect(dates.status).toBe(409);
    expect(await errorOf(dates)).toMatchObject({ details: { reason: "checked_in" } });

    const response = await change(
      row.id,
      changeOf(view, {
        surname: "Hailu",
        idDocumentType: "passport",
        idNumber: "EP1234567",
      }),
    );
    expect(response.status).toBe(200);
    expect(await dataOf<BookingWithContactView>(response)).toMatchObject({
      status: "checked_in",
      guest: { surname: "Hailu", idDocumentType: "passport", idNumber: "EP1234567" },
      version: 1,
    });
    const entries = await auditEntries("booking.changed", desk.id);
    const entry = entries.find((e) => e.entityId === row.id)!;
    expect(entry.after).toMatchObject({ surname: "Hailu", idDocumentType: "passport" });
    expect(JSON.stringify(entry.after)).not.toContain("EP1234567");
  });

  it("a final booking is refused with not_live", async () => {
    const { type } = await roomType(1);
    const mine = await booked({
      roomTypeId: type.id,
      checkInDate: "2027-12-12",
      checkOutDate: "2027-12-14",
    });
    await call("POST", `/api/v1/inn/bookings/${mine.id}/cancel`, desk.cookie, {});
    const response = await change(mine.id, changeOf(mine, { version: 1 }));
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({ details: { reason: "not_live" } });
  });
});

describe("Cancel and no-show", () => {
  it("Guest cancels: cancelled with the note recorded, and its nights free at once", async () => {
    const {
      rooms: [room],
    } = await roomType(1);
    const mine = await booked({
      roomId: room!.id,
      checkInDate: "2027-12-17",
      checkOutDate: "2027-12-19",
    });
    const response = await call("POST", `/api/v1/inn/bookings/${mine.id}/cancel`, desk.cookie, {
      note: "Changed plans",
    });
    expect(response.status).toBe(200);
    const view = await dataOf<BookingWithContactView>(response);
    expect(view).toMatchObject({ status: "cancelled", endedAt: now.toISOString() });

    const [entry] = (await auditEntries("booking.cancelled", desk.id)).filter(
      (e) => e.entityId === mine.id,
    );
    expect(entry).toMatchObject({
      before: { status: "booked" },
      after: { status: "cancelled", note: "Changed plans" },
    });
    expect(heard).toContainEqual(["frontdesk", { type: "booking.changed", id: mine.id }]);
    await booked({ roomId: room!.id, checkInDate: "2027-12-17", checkOutDate: "2027-12-19" });
  });

  it("refuses to cancel a checked-in booking", async () => {
    const {
      type,
      rooms: [room],
    } = await roomType(1);
    const row = await stored({
      roomTypeId: type.id,
      roomId: room!.id,
      checkInDate: "2027-12-10",
      checkOutDate: "2027-12-12",
      status: "checked_in",
    });
    const response = await call("POST", `/api/v1/inn/bookings/${row.id}/cancel`, desk.cookie, {});
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({ details: { reason: "checked_in" } });
  });

  it("Guest never arrives: yesterday's booking is marked no-show and its nights free", async () => {
    const { type } = await roomType(1);
    const row = await stored({
      roomTypeId: type.id,
      checkInDate: "2027-12-09",
      checkOutDate: "2027-12-11",
    });
    const response = await call("POST", `/api/v1/inn/bookings/${row.id}/no-show`, desk.cookie);
    expect(response.status).toBe(200);
    expect(await dataOf<BookingWithContactView>(response)).toMatchObject({
      status: "no_show",
      endedAt: now.toISOString(),
    });
    expect((await auditEntries("booking.no-show", desk.id)).map((e) => e.entityId)).toContain(
      row.id,
    );
    await booked({ roomTypeId: type.id, checkInDate: "2027-12-10", checkOutDate: "2027-12-11" });
  });

  it("No-show on the arrival date: refused, because the guest may still arrive today", async () => {
    const { type } = await roomType(1);
    const row = await stored({
      roomTypeId: type.id,
      checkInDate: "2027-12-10",
      checkOutDate: "2027-12-12",
    });
    const response = await call("POST", `/api/v1/inn/bookings/${row.id}/no-show`, desk.cookie);
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({ details: { reason: "not_started" } });

    now = new Date("2027-12-11T00:30:00+03:00");
    const next = await call("POST", `/api/v1/inn/bookings/${row.id}/no-show`, desk.cookie);
    expect(next.status).toBe(200);
  });
});

describe("Reading and retries", () => {
  it("GET /inn/bookings/{id} answers the booking with the guest's contact", async () => {
    const { type } = await roomType(1);
    const mine = await booked({
      roomTypeId: type.id,
      checkInDate: "2027-12-12",
      checkOutDate: "2027-12-14",
    });
    const response = await call("GET", `/api/v1/inn/bookings/${mine.id}`, desk.cookie);
    expect(response.status).toBe(200);
    expect(await dataOf<BookingWithContactView>(response)).toEqual(mine);
    expect((await call("GET", `/api/v1/inn/bookings/${newId()}`, desk.cookie)).status).toBe(404);
    expect((await call("GET", `/api/v1/inn/bookings/${mine.id}`, waiter.cookie)).status).toBe(403);
  });

  it("a repeated create with the same Idempotency-Key saves one booking", async () => {
    const { type } = await roomType(2);
    const key = newId();
    const body = {
      roomTypeId: type.id,
      checkInDate: "2027-12-12",
      checkOutDate: "2027-12-14",
    };
    const first = await book(body, desk.cookie, key);
    const again = await book(body, desk.cookie, key);
    expect(first.status).toBe(201);
    expect(again.status).toBe(201);
    expect((await dataOf<BookingWithContactView>(again)).id).toBe(
      (await dataOf<BookingWithContactView>(first)).id,
    );
    expect(await db.booking.count({ where: { roomTypeId: type.id } })).toBe(1);
  });

  it("a repeated cancel with the same key cancels once", async () => {
    const { type } = await roomType(1);
    const mine = await booked({
      roomTypeId: type.id,
      checkInDate: "2027-12-12",
      checkOutDate: "2027-12-14",
    });
    const key = newId();
    const path = `/api/v1/inn/bookings/${mine.id}/cancel`;
    expect((await call("POST", path, desk.cookie, {}, key)).status).toBe(200);
    expect((await call("POST", path, desk.cookie, {}, key)).status).toBe(200);
    expect(
      (await auditEntries("booking.cancelled", desk.id)).filter((e) => e.entityId === mine.id),
    ).toHaveLength(1);
  });
});
