import type {
  InnSettingsView,
  RealtimeEvent,
  RealtimeTopic,
  RoomTypeView,
  RoomView,
} from "@waldo/contracts";
import { newId } from "@waldo/shared";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { realtime } from "@/server/realtime";
import { auditEntries, signedInStaff } from "./helpers";
import { localDate } from "./lounge-booking-helpers";
import { call, dataOf, errorOf } from "./service-helpers";

/**
 * Room types, rooms and the inn settings (FEATURE-0602; room-inventory spec;
 * EPIC-06/D4 to D6, D23, D24) through the mounted `/api` route, against a
 * real database. Bookings are written straight to the database here, since
 * booking is another feature's.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "inn-rooms-admin@example.et");
const desk = await signedInStaff("front_desk", "inn-rooms-desk@example.et");
const keeper = await signedInStaff("housekeeping", "inn-rooms-keeper@example.et");
const waiter = await signedInStaff("waiter", "inn-rooms-waiter@example.et");

const heard: [RealtimeTopic, RealtimeEvent][] = [];
realtime.memory!.subscribe(["frontdesk", "housekeeping"], (topic, event) =>
  heard.push([topic, event]),
);
beforeEach(() => {
  heard.length = 0;
});

const expectRoomChanged = (id: string) => {
  expect(heard).toContainEqual(["frontdesk", { type: "room.changed", id }]);
  expect(heard).toContainEqual(["housekeeping", { type: "room.changed", id }]);
};

let types = 0;
/** A room type of its own for each test, so counts are the test's. */
async function addType(change: Record<string, unknown> = {}): Promise<RoomTypeView> {
  const response = await call("POST", "/api/v1/inn/room-types", admin.cookie, {
    name: `Type ${++types}`,
    maxGuests: 2,
    nightlyRate: 350_000,
    ...change,
  });
  expect(response.status).toBe(201);
  return dataOf<RoomTypeView>(response);
}

let numbers = 0;
async function addRoom(roomTypeId: string, number = `R${++numbers}`): Promise<RoomView> {
  const response = await call("POST", "/api/v1/inn/rooms", admin.cookie, {
    number,
    floor: 1,
    roomTypeId,
  });
  expect(response.status).toBe(201);
  return dataOf<RoomView>(response);
}

/** A live booking written to the database, of a room or of a type. */
async function bookingOf(
  place: { roomId: string; roomTypeId: string } | { roomTypeId: string },
  from: string,
  to: string,
  status: "booked" | "checked_in" | "checked_out" = "booked",
) {
  const guest = await db.guest.create({
    data: { id: newId(), fullName: "Ahmed Ali", surname: "Ali", phone: "0911234567" },
  });
  const stay = status === "booked" ? {} : { checkedInAt: new Date(), checkedInById: admin.id };
  const out =
    status === "checked_out" ? { checkedOutAt: new Date(), checkedOutById: admin.id } : {};
  return db.booking.create({
    data: {
      id: newId(),
      guestId: guest.id,
      ...place,
      guests: 1,
      checkInDate: new Date(`${from}T00:00:00.000Z`),
      checkOutDate: new Date(`${to}T00:00:00.000Z`),
      status,
      ...stay,
      ...out,
      createdById: admin.id,
    },
  });
}

const changeRoom = (room: RoomView, change: Record<string, unknown>, cookie = admin.cookie) =>
  call("PATCH", `/api/v1/inn/rooms/${room.id}`, cookie, {
    number: room.number,
    floor: room.floor,
    roomTypeId: room.roomType.id,
    version: room.version,
    ...change,
  });

const removeRoom = (room: RoomView, version = room.version) =>
  call("DELETE", `/api/v1/inn/rooms/${room.id}`, admin.cookie, { version });

const listedRooms = async () =>
  dataOf<RoomView[]>(await call("GET", "/api/v1/inn/rooms", admin.cookie));

const nextWeek = localDate(7);
const nextWeekEnd = localDate(9);

describe("The inn settings (D6)", () => {
  // First, while the database has no settings row's change yet.
  it("Default times: 14:00 and 11:00 in Addis Ababa", async () => {
    const response = await call("GET", "/api/v1/inn/settings", admin.cookie);
    expect(response.status).toBe(200);
    expect(await dataOf<InnSettingsView>(response)).toMatchObject({
      checkInTime: "14:00",
      checkOutTime: "11:00",
      timezone: "Africa/Addis_Ababa",
    });
  });

  it("answers holders of view, booking, clean or settings, and refuses a waiter", async () => {
    for (const person of [desk, keeper, admin]) {
      expect((await call("GET", "/api/v1/inn/settings", person.cookie)).status).toBe(200);
    }
    const refused = await call("GET", "/api/v1/inn/settings", waiter.cookie);
    expect(refused.status).toBe(403);
  });

  it("Admin changes the times: saved, version-checked and audited", async () => {
    const before = await dataOf<InnSettingsView>(
      await call("GET", "/api/v1/inn/settings", admin.cookie),
    );
    const response = await call("PATCH", "/api/v1/inn/settings", admin.cookie, {
      checkInTime: "15:00",
      checkOutTime: "10:30",
      version: before.version,
    });
    expect(response.status).toBe(200);
    const after = await dataOf<InnSettingsView>(response);
    expect(after).toMatchObject({
      checkInTime: "15:00",
      checkOutTime: "10:30",
      version: before.version + 1,
    });
    expect(
      await dataOf<InnSettingsView>(await call("GET", "/api/v1/inn/settings", desk.cookie)),
    ).toEqual(after);

    const [entry] = await auditEntries("settings.inn-changed", admin.id);
    expect(entry).toMatchObject({
      entityType: "settings",
      entityId: "inn",
      before: { checkInTime: "14:00", checkOutTime: "11:00" },
      after: { checkInTime: "15:00", checkOutTime: "10:30" },
    });
    // No signal: screens read the times when they open (D23).
    expect(heard).toEqual([]);

    const stale = await call("PATCH", "/api/v1/inn/settings", admin.cookie, {
      checkInTime: "16:00",
      checkOutTime: "10:00",
      version: before.version,
    });
    expect(stale.status).toBe(409);
    expect((await errorOf(stale)).code).toBe("record_changed");

    // Back to the defaults, so the rest of the file's nights turn at 11:00.
    const reset = await call("PATCH", "/api/v1/inn/settings", admin.cookie, {
      checkInTime: "14:00",
      checkOutTime: "11:00",
      version: after.version,
    });
    expect(reset.status).toBe(200);
  });

  it("refuses a time that is not HH:MM, and anyone but admin", async () => {
    const { version } = await dataOf<InnSettingsView>(
      await call("GET", "/api/v1/inn/settings", admin.cookie),
    );
    const bad = await call("PATCH", "/api/v1/inn/settings", admin.cookie, {
      checkInTime: "25:00",
      checkOutTime: "11:00",
      version,
    });
    expect(bad.status).toBe(422);
    const desks = await call("PATCH", "/api/v1/inn/settings", desk.cookie, {
      checkInTime: "14:00",
      checkOutTime: "11:00",
      version,
    });
    expect(desks.status).toBe(403);
  });
});

describe("Room types (D4)", () => {
  it("Add a room type: Deluxe Double, 2 guests, 3,500 ETB, listed and audited", async () => {
    const response = await call("POST", "/api/v1/inn/room-types", admin.cookie, {
      name: "  Deluxe Double ",
      maxGuests: 2,
      nightlyRate: 350_000,
      description: "A double bed and a balcony",
    });
    expect(response.status).toBe(201);
    const deluxe = await dataOf<RoomTypeView>(response);
    expect(deluxe).toMatchObject({
      name: "Deluxe Double",
      maxGuests: 2,
      nightlyRate: 350_000,
      description: "A double bed and a balcony",
      rooms: 0,
      version: 0,
    });
    const listed = await dataOf<RoomTypeView[]>(
      await call("GET", "/api/v1/inn/room-types", admin.cookie),
    );
    expect(listed).toContainEqual(deluxe);

    const [entry] = await auditEntries("room-type.created", admin.id);
    expect(entry).toMatchObject({
      entityType: "room-type",
      entityId: deluxe.id,
      before: null,
      after: { name: "Deluxe Double", maxGuests: 2, nightlyRate: 350_000 },
    });
    expectRoomChanged(deluxe.id);
  });

  it("Duplicate type name: 'deluxe double' is refused on the name", async () => {
    const response = await call("POST", "/api/v1/inn/room-types", admin.cookie, {
      name: "deluxe double",
      maxGuests: 2,
      nightlyRate: 350_000,
    });
    expect(response.status).toBe(422);
    const error = await errorOf(response);
    expect(error.code).toBe("validation");
    expect(error.details?.fields).toEqual([
      { field: "name", messages: ["Another room type has this name"] },
    ]);

    // Renaming another type to it is refused the same way.
    const twin = await addType();
    const renamed = await call("PATCH", `/api/v1/inn/room-types/${twin.id}`, admin.cookie, {
      name: "DELUXE DOUBLE",
      maxGuests: 2,
      nightlyRate: 350_000,
      version: twin.version,
    });
    expect(renamed.status).toBe(422);
  });

  it("Rate not positive: a rate of 0 ETB is refused on the rate", async () => {
    const response = await call("POST", "/api/v1/inn/room-types", admin.cookie, {
      name: "Free room",
      maxGuests: 2,
      nightlyRate: 0,
    });
    expect(response.status).toBe(422);
    const fields = (await errorOf(response)).details?.fields as { field: string }[];
    expect(fields.map((f) => f.field)).toEqual(["nightlyRate"]);
  });

  it("Not allowed: front desk can neither add a room type nor change a rate", async () => {
    const type = await addType();
    const added = await call("POST", "/api/v1/inn/room-types", desk.cookie, {
      name: "Suite",
      maxGuests: 4,
      nightlyRate: 900_000,
    });
    expect(added.status).toBe(403);
    const changed = await call("PATCH", `/api/v1/inn/room-types/${type.id}`, desk.cookie, {
      name: type.name,
      maxGuests: type.maxGuests,
      nightlyRate: 380_000,
      version: type.version,
    });
    expect(changed.status).toBe(403);
    expect((await call("GET", "/api/v1/inn/room-types", desk.cookie)).status).toBe(403);
    expect((await db.roomType.findUniqueOrThrow({ where: { id: type.id } })).nightlyRate).toBe(
      350_000,
    );
  });

  it("an edit is version-checked and audited with the rate before and after", async () => {
    const type = await addType();
    const body = {
      name: type.name,
      maxGuests: 3,
      nightlyRate: 380_000,
      description: "Now with a sofa bed",
      version: type.version,
    };
    const response = await call("PATCH", `/api/v1/inn/room-types/${type.id}`, admin.cookie, body);
    expect(response.status).toBe(200);
    expect(await dataOf<RoomTypeView>(response)).toMatchObject({
      maxGuests: 3,
      nightlyRate: 380_000,
      description: "Now with a sofa bed",
      version: 1,
    });
    const entries = await auditEntries("room-type.changed", admin.id);
    expect(entries.find((e) => e.entityId === type.id)).toMatchObject({
      before: { nightlyRate: 350_000, maxGuests: 2, description: null },
      after: { nightlyRate: 380_000, maxGuests: 3, description: "Now with a sofa bed" },
    });
    expectRoomChanged(type.id);

    const stale = await call("PATCH", `/api/v1/inn/room-types/${type.id}`, admin.cookie, body);
    expect(stale.status).toBe(409);
    expect((await errorOf(stale)).code).toBe("record_changed");

    const missing = await call("PATCH", `/api/v1/inn/room-types/${newId()}`, admin.cookie, body);
    expect(missing.status).toBe(404);
  });

  it("Rate rises mid-stay: a night posted at 3,500 ETB stays 3,500 ETB", async () => {
    const type = await addType();
    const room = await addRoom(type.id);
    const stay = await bookingOf(
      { roomId: room.id, roomTypeId: type.id },
      localDate(-1),
      localDate(2),
      "checked_in",
    );
    const folio = await db.folio.create({ data: { id: newId(), bookingId: stay.id } });
    const night = await db.folioLine.create({
      data: {
        id: newId(),
        folioId: folio.id,
        kind: "night",
        description: `Night · ${type.name}`,
        amount: type.nightlyRate,
        nightDate: stay.checkInDate,
      },
    });

    const response = await call("PATCH", `/api/v1/inn/room-types/${type.id}`, admin.cookie, {
      name: type.name,
      maxGuests: type.maxGuests,
      nightlyRate: 380_000,
      version: type.version,
    });
    expect(response.status).toBe(200);
    // The posted night keeps its amount; later nights read the type's new rate (D12).
    const lines = await db.folioLine.findMany({ where: { folioId: folio.id } });
    expect(lines).toEqual([expect.objectContaining({ id: night.id, amount: 350_000 })]);
    expect((await db.roomType.findUniqueOrThrow({ where: { id: type.id } })).nightlyRate).toBe(
      380_000,
    );
  });
});

describe("Rooms (D5)", () => {
  it("Add a room: 106, a Standard on floor 1, ready, listed and audited", async () => {
    const standard = await addType({ name: "Standard" });
    const response = await call("POST", "/api/v1/inn/rooms", admin.cookie, {
      number: " 106 ",
      floor: 1,
      roomTypeId: standard.id,
    });
    expect(response.status).toBe(201);
    const room = await dataOf<RoomView>(response);
    expect(room).toMatchObject({
      number: "106",
      floor: 1,
      roomType: { id: standard.id, name: "Standard" },
      status: "ready",
      outOfOrderNote: null,
      version: 0,
    });
    expect(await listedRooms()).toContainEqual(room);
    const counted = await dataOf<RoomTypeView[]>(
      await call("GET", "/api/v1/inn/room-types", admin.cookie),
    );
    expect(counted.find((t) => t.id === standard.id)?.rooms).toBe(1);

    const entries = await auditEntries("room.created", admin.id);
    expect(entries.find((e) => e.entityId === room.id)).toMatchObject({
      entityType: "room",
      before: null,
      after: { number: "106", floor: 1, roomTypeId: standard.id, roomType: "Standard" },
    });
    expectRoomChanged(room.id);
  });

  it("lists rooms by number, 9 before 10, and only for admin", async () => {
    const type = await addType();
    await addRoom(type.id, "A10");
    await addRoom(type.id, "A9");
    const order = (await listedRooms()).map((room) => room.number);
    expect(order.indexOf("A9")).toBeLessThan(order.indexOf("A10"));
    expect((await call("GET", "/api/v1/inn/rooms", desk.cookie)).status).toBe(403);
  });

  it("Duplicate room number: a second 104 is not created", async () => {
    const type = await addType();
    await addRoom(type.id, "104");
    const response = await call("POST", "/api/v1/inn/rooms", admin.cookie, {
      number: "104",
      floor: 2,
      roomTypeId: type.id,
    });
    expect(response.status).toBe(409);
    const error = await errorOf(response);
    expect(error.details).toMatchObject({ reason: "duplicate_number" });
    expect((await listedRooms()).filter((room) => room.number === "104")).toHaveLength(1);

    // Renumbering another room to it is refused the same way.
    const other = await addRoom(type.id);
    const renumbered = await changeRoom(other, { number: "104" });
    expect(renumbered.status).toBe(409);
    expect((await errorOf(renumbered)).details).toMatchObject({ reason: "duplicate_number" });
  });

  it("refuses an unknown type, and front desk", async () => {
    const unknown = await call("POST", "/api/v1/inn/rooms", admin.cookie, {
      number: "Z1",
      floor: 1,
      roomTypeId: newId(),
    });
    expect(unknown.status).toBe(422);
    expect((await errorOf(unknown)).details?.fields).toEqual([
      { field: "roomTypeId", messages: ["No such room type"] },
    ]);
    const type = await addType();
    const desks = await call("POST", "/api/v1/inn/rooms", desk.cookie, {
      number: "Z1",
      floor: 1,
      roomTypeId: type.id,
    });
    expect(desks.status).toBe(403);
  });

  it("changes a free room's number, floor and type, version-checked and audited", async () => {
    const twin = await addType({ name: "Twin" });
    const deluxe = await addType({ name: "Deluxe" });
    const room = await addRoom(twin.id, "201");
    const response = await changeRoom(room, { number: "202", floor: 2, roomTypeId: deluxe.id });
    expect(response.status).toBe(200);
    expect(await dataOf<RoomView>(response)).toMatchObject({
      number: "202",
      floor: 2,
      roomType: { id: deluxe.id, name: "Deluxe" },
      version: 1,
    });
    const entries = await auditEntries("room.changed", admin.id);
    expect(entries.find((e) => e.entityId === room.id)).toMatchObject({
      before: { number: "201", floor: 1, roomType: "Twin" },
      after: { number: "202", floor: 2, roomType: "Deluxe" },
    });
    expectRoomChanged(room.id);

    const stale = await changeRoom(room, { floor: 3 });
    expect(stale.status).toBe(409);
    expect((await errorOf(stale)).code).toBe("record_changed");
  });

  it("Change the type of a booked room: the type stays Twin and admin is told about the booking", async () => {
    const twin = await addType({ name: "Twin room" });
    const deluxe = await addType({ name: "Deluxe room" });
    const room = await addRoom(twin.id, "104B");
    const booking = await bookingOf(
      { roomId: room.id, roomTypeId: twin.id },
      nextWeek,
      nextWeekEnd,
    );
    heard.length = 0;

    const response = await changeRoom(room, { roomTypeId: deluxe.id });
    expect(response.status).toBe(409);
    const error = await errorOf(response);
    expect(error.details).toEqual({
      reason: "room_has_booking",
      bookings: [
        {
          id: booking.id,
          guestName: "Ahmed Ali",
          checkInDate: nextWeek,
          checkOutDate: nextWeekEnd,
        },
      ],
    });
    const after = await db.room.findUniqueOrThrow({ where: { id: room.id } });
    expect(after).toMatchObject({ roomTypeId: twin.id, version: 0 });
    expect(heard).toEqual([]);

    // A change that keeps the type is not refused.
    expect((await changeRoom(room, { floor: 4 })).status).toBe(200);
  });

  it("refuses a type change that leaves the old type with fewer rooms than bookings", async () => {
    const twin = await addType();
    const deluxe = await addType();
    const a = await addRoom(twin.id);
    await addRoom(twin.id);
    // Two bookings of the type with no room yet, on next week's nights.
    await bookingOf({ roomTypeId: twin.id }, nextWeek, nextWeekEnd);
    await bookingOf({ roomTypeId: twin.id }, localDate(8), localDate(10));

    const response = await changeRoom(a, { roomTypeId: deluxe.id });
    expect(response.status).toBe(409);
    expect((await errorOf(response)).details).toEqual({ reason: "type_full", night: localDate(8) });

    // An out-of-order room counts for nothing already, so it may go.
    await db.room.update({
      where: { id: a.id },
      data: { status: "out_of_order", outOfOrderNote: "Leak" },
    });
    expect((await changeRoom(a, { roomTypeId: deluxe.id })).status).toBe(200);
  });

  it("does not count ended stays and cancelled bookings as holding the room", async () => {
    const twin = await addType();
    const deluxe = await addType();
    const room = await addRoom(twin.id);
    await bookingOf(
      { roomId: room.id, roomTypeId: twin.id },
      localDate(-5),
      localDate(-3),
      "checked_out",
    );
    const cancelled = await bookingOf(
      { roomId: room.id, roomTypeId: twin.id },
      nextWeek,
      nextWeekEnd,
    );
    await db.booking.update({
      where: { id: cancelled.id },
      data: { status: "cancelled", endedAt: new Date() },
    });
    expect((await changeRoom(room, { roomTypeId: deluxe.id })).status).toBe(200);
  });
});

describe("Room removal (D5)", () => {
  it("Room with a future booking: the room stays and admin is told about the booking", async () => {
    const type = await addType();
    const room = await addRoom(type.id);
    const booking = await bookingOf(
      { roomId: room.id, roomTypeId: type.id },
      nextWeek,
      nextWeekEnd,
    );

    const response = await removeRoom(room);
    expect(response.status).toBe(409);
    const error = await errorOf(response);
    expect(error.details).toMatchObject({
      reason: "room_has_booking",
      bookings: [{ id: booking.id, checkInDate: nextWeek, checkOutDate: nextWeekEnd }],
    });
    expect((await listedRooms()).map((r) => r.id)).toContain(room.id);
  });

  it("refuses an occupied room, even when the guest is overdue", async () => {
    const type = await addType();
    const room = await addRoom(type.id);
    await bookingOf(
      { roomId: room.id, roomTypeId: type.id },
      localDate(-4),
      localDate(-2),
      "checked_in",
    );
    const response = await removeRoom(room);
    expect(response.status).toBe(409);
    expect((await errorOf(response)).details).toMatchObject({ reason: "room_has_booking" });
  });

  it("refuses to leave the type with fewer rooms than its bookings", async () => {
    const type = await addType();
    const room = await addRoom(type.id);
    await bookingOf({ roomTypeId: type.id }, nextWeek, nextWeekEnd);
    const response = await removeRoom(room);
    expect(response.status).toBe(409);
    expect((await errorOf(response)).details).toEqual({ reason: "type_full", night: nextWeek });
  });

  it("Remove a free room: 106 is no longer listed, its past stays keep it, and the number is free", async () => {
    const type = await addType();
    const room = await addRoom(type.id, "306");
    const past = await bookingOf(
      { roomId: room.id, roomTypeId: type.id },
      localDate(-5),
      localDate(-3),
      "checked_out",
    );

    const stale = await removeRoom(room, room.version + 1);
    expect(stale.status).toBe(409);
    expect((await errorOf(stale)).code).toBe("record_changed");

    const response = await removeRoom(room);
    expect(response.status).toBe(200);
    expect((await listedRooms()).map((r) => r.id)).not.toContain(room.id);
    const counted = await dataOf<RoomTypeView[]>(
      await call("GET", "/api/v1/inn/room-types", admin.cookie),
    );
    expect(counted.find((t) => t.id === type.id)?.rooms).toBe(0);
    expect((await db.booking.findUniqueOrThrow({ where: { id: past.id } })).roomId).toBe(room.id);

    const entries = await auditEntries("room.removed", admin.id);
    expect(entries.find((e) => e.entityId === room.id)).toMatchObject({
      before: { number: "306", roomTypeId: type.id },
      after: null,
    });
    expectRoomChanged(room.id);

    // Removed already, and so not found.
    expect((await removeRoom(room, room.version + 1)).status).toBe(404);
    // A new room can take the number.
    expect((await addRoom(type.id, "306")).number).toBe("306");
  });
});
