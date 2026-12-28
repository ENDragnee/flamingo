import type { BookingWithContactView, CheckInRoom, StayView } from "@waldo/contracts";
import { newId } from "@waldo/shared";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { clock } from "@/server/clock";
import { db } from "@/server/db";
import { auditEntries, signedInStaff } from "./helpers";
import {
  addBooking,
  addRoom,
  addRoomType,
  at,
  bookingOf,
  checkInBody,
  checkInOk,
  nightsOf,
  roomStatus,
  settle,
} from "./inn-stays-helpers";
import { call, dataOf, errorOf, listen } from "./service-helpers";

/**
 * Stays (FEATURE-0604, tasks 4.1 and 4.3 to 4.6; room-bookings, guest-folio
 * and housekeeping specs; EPIC-06/D11, D13 to D15, D23, D24) through the
 * mounted `/api` route against a real database, with a fixed clock in the
 * venue's time zone (UTC+3, check-out at 11:00).
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const desk = await signedInStaff("front_desk", "stay-desk@example.et");
const keeper = await signedInStaff("housekeeping", "stay-keeper@example.et");

let now = at("2027-03-12", "16:00");
beforeEach(() => {
  vi.spyOn(clock, "now").mockImplementation(() => now);
});

const deluxe = await addRoomType("Deluxe Double", 350_000);
const twin = await addRoomType("Twin", 280_000);

const checkIn = (id: string, body: unknown, key?: string, cookie = desk.cookie) =>
  call("POST", `/api/v1/inn/bookings/${id}/check-in`, cookie, body, key);
const checkOut = (id: string, version: number, key?: string) =>
  call("POST", `/api/v1/inn/bookings/${id}/check-out`, desk.cookie, { version }, key);
const departure = (id: string, checkOutDate: string, version: number) =>
  call("POST", `/api/v1/inn/bookings/${id}/departure`, desk.cookie, { checkOutDate, version });
const move = (id: string, body: Record<string, unknown>) =>
  call("POST", `/api/v1/inn/bookings/${id}/move`, desk.cookie, body);
const entriesOf = async (action: string, id: string) =>
  (await auditEntries(action, desk.id)).filter((entry) => entry.entityId === id);
const versionOf = async (id: string) => (await bookingOf(id)).version;

describe("Check-in (4.1)", () => {
  it("Check in by room type: the room is occupied and the folio is open with the first night", async () => {
    now = at("2027-03-12", "16:00");
    const r201 = await addRoom(deluxe.id);
    const r202 = await addRoom(deluxe.id, "dirty");
    await addRoom(twin.id);
    const booking = await addBooking(desk.id, {
      roomTypeId: deluxe.id,
      checkInDate: "2027-03-12",
      checkOutDate: "2027-03-14",
    });

    const rooms = await call("GET", `/api/v1/inn/bookings/${booking.id}/rooms`, desk.cookie);
    expect(rooms.status).toBe(200);
    const listed = await dataOf<CheckInRoom[]>(rooms);
    expect(listed.map((room) => room.id)).toEqual([r201.id, r202.id]);
    expect(listed[0]).toMatchObject({ status: "ready", booked: false });

    const live = listen(["frontdesk", "housekeeping"]);
    const response = await checkIn(booking.id, checkInBody(r201.id), "check-in-1");
    expect(response.status).toBe(200);
    const stay = await dataOf<StayView>(response);
    expect(stay.booking).toMatchObject({
      status: "checked_in",
      room: { id: r201.id, number: r201.number },
      checkInDate: "2027-03-12",
      folioId: stay.folio.id,
      guest: { idDocumentType: "passport", idNumber: "EP1234567" },
    });
    expect(stay.folio).toMatchObject({ status: "open", balance: 350_000 });
    expect(stay.folio.lines).toMatchObject([
      {
        kind: "night",
        nightDate: "2027-03-12",
        description: "Night of 12 Mar · Deluxe Double",
        amount: 350_000,
        postedBy: { id: desk.id },
      },
    ]);
    expect(await roomStatus(r201.id)).toBe("occupied");
    expect(
      await db.roomStatusLog.findMany({
        where: { roomId: r201.id },
        select: { from: true, to: true },
      }),
    ).toEqual([{ from: "ready", to: "occupied" }]);
    const row = await bookingOf(booking.id);
    expect(row).toMatchObject({ checkedInById: desk.id, checkedInAt: now });

    // D23: the booking and the room on both topics, the folio on frontdesk.
    expect(live.heard).toEqual(
      expect.arrayContaining([
        ["frontdesk", { type: "booking.changed", id: booking.id }],
        ["housekeeping", { type: "booking.changed", id: booking.id }],
        ["frontdesk", { type: "room.changed", id: r201.id }],
        ["housekeeping", { type: "room.changed", id: r201.id }],
        ["frontdesk", { type: "folio.changed", id: stay.folio.id }],
      ]),
    );
    expect(live.heard).not.toContainEqual([
      "housekeeping",
      { type: "folio.changed", id: stay.folio.id },
    ]);
    live.stop();

    // D24: the entry, with the ID number redacted.
    const [entry] = await entriesOf("booking.checked-in", booking.id);
    expect(entry).toMatchObject({
      entityType: "booking",
      before: { status: "booked", room: null, checkInDate: "2027-03-12" },
      after: {
        status: "checked_in",
        room: r201.number,
        idDocumentType: "passport",
        idNumber: "[REDACTED]",
        folioId: stay.folio.id,
        nightsPosted: 1,
      },
    });

    // A replayed check-in answers the same stay and writes nothing more.
    const replay = await checkIn(booking.id, checkInBody(r201.id), "check-in-1");
    expect(replay.status).toBe(200);
    expect((await dataOf<StayView>(replay)).folio.id).toBe(stay.folio.id);
    expect(await db.folio.count({ where: { bookingId: booking.id } })).toBe(1);
    expect(await entriesOf("booking.checked-in", booking.id)).toHaveLength(1);
    expect(await db.folioLine.count({ where: { folioId: stay.folio.id } })).toBe(1);

    // Without the key, it is checked in already.
    const again = await checkIn(booking.id, checkInBody(r201.id, row.version));
    expect(again.status).toBe(409);
    expect((await errorOf(again)).details).toEqual({ reason: "checked_in" });
  });

  it("Room not ready: a dirty room is refused with its status, and nothing is written", async () => {
    now = at("2027-03-12", "15:00");
    const dirty = await addRoom(deluxe.id, "dirty");
    const booking = await addBooking(desk.id, {
      roomTypeId: deluxe.id,
      roomId: dirty.id,
      checkInDate: "2027-03-12",
      checkOutDate: "2027-03-13",
    });
    const response = await checkIn(booking.id, checkInBody(dirty.id));
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      message: "Room is not ready",
      details: { reason: "room_not_ready", status: "dirty" },
    });
    const row = await db.booking.findUniqueOrThrow({
      where: { id: booking.id },
      include: { guest: true, folio: true },
    });
    expect(row).toMatchObject({ status: "booked", checkedInAt: null, folio: null, version: 0 });
    expect(row.guest).toMatchObject({ idDocumentType: null, idNumber: null });
    expect(await db.roomStatusLog.count({ where: { roomId: dirty.id } })).toBe(0);
    expect(await entriesOf("booking.checked-in", booking.id)).toEqual([]);

    // Its own room is listed, after the ready ones, so the screen can offer another.
    const ready = await addRoom(deluxe.id);
    const rooms = await dataOf<CheckInRoom[]>(
      await call("GET", `/api/v1/inn/bookings/${booking.id}/rooms`, desk.cookie),
    );
    const mine = rooms.find((room) => room.id === dirty.id);
    expect(mine).toMatchObject({ status: "dirty", booked: true });
    expect(rooms.findIndex((room) => room.id === ready.id)).toBeLessThan(rooms.indexOf(mine!));
  });

  it("Before the arrival date: a booking for tomorrow is refused with `not_arrived`", async () => {
    now = at("2027-03-12", "18:00");
    const room = await addRoom(deluxe.id);
    const booking = await addBooking(desk.id, {
      roomTypeId: deluxe.id,
      checkInDate: "2027-03-13",
      checkOutDate: "2027-03-14",
    });
    const response = await checkIn(booking.id, checkInBody(room.id));
    expect(response.status).toBe(409);
    expect((await errorOf(response)).details).toEqual({ reason: "not_arrived" });
    expect((await bookingOf(booking.id)).status).toBe("booked");
    expect(await roomStatus(room.id)).toBe("ready");
  });

  it("A stay that has passed is refused with `stay_over`", async () => {
    now = at("2027-03-14", "12:00");
    const room = await addRoom(deluxe.id);
    const booking = await addBooking(desk.id, {
      roomTypeId: deluxe.id,
      checkInDate: "2027-03-12",
      checkOutDate: "2027-03-14",
    });
    const response = await checkIn(booking.id, checkInBody(room.id));
    expect(response.status).toBe(409);
    expect((await errorOf(response)).details).toEqual({ reason: "stay_over" });
  });

  it("Late arrival: a 12 to 14 March guest arriving on the 13th at 16:00 starts on the 13th", async () => {
    now = at("2027-03-13", "16:00");
    const room = await addRoom(deluxe.id);
    const booking = await addBooking(desk.id, {
      roomTypeId: deluxe.id,
      checkInDate: "2027-03-12",
      checkOutDate: "2027-03-14",
    });
    const stay = await checkInOk(booking.id, room.id, desk.cookie);
    expect(stay.booking).toMatchObject({ checkInDate: "2027-03-13", nights: 1 });
    expect(await nightsOf(stay.folio.id)).toEqual([
      { night: "2027-03-13", amount: 350_000, postedById: desk.id },
    ]);
  });

  it("An early arrival before the check-out time is charged its first night only", async () => {
    now = at("2027-03-12", "09:00");
    const room = await addRoom(deluxe.id);
    const booking = await addBooking(desk.id, {
      roomTypeId: deluxe.id,
      checkInDate: "2027-03-12",
      checkOutDate: "2027-03-14",
    });
    const stay = await checkInOk(booking.id, room.id, desk.cookie);
    expect((await nightsOf(stay.folio.id)).map(({ night }) => night)).toEqual(["2027-03-12"]);
  });

  it("Check in without an ID: the ID number is named, and nothing is written", async () => {
    now = at("2027-03-12", "16:00");
    const room = await addRoom(deluxe.id);
    const booking = await addBooking(desk.id, {
      roomTypeId: deluxe.id,
      checkInDate: "2027-03-12",
      checkOutDate: "2027-03-13",
    });
    const response = await checkIn(booking.id, { ...checkInBody(room.id), idNumber: "  " });
    expect(response.status).toBe(422);
    expect(JSON.stringify(await errorOf(response))).toContain("idNumber");
    expect((await bookingOf(booking.id)).status).toBe("booked");
    expect(await roomStatus(room.id)).toBe("ready");
  });

  it("A room of another type is refused on `roomId`; a stale version with `record_changed`", async () => {
    now = at("2027-03-12", "16:00");
    const twinRoom = await addRoom(twin.id);
    const room = await addRoom(deluxe.id);
    const booking = await addBooking(desk.id, {
      roomTypeId: deluxe.id,
      checkInDate: "2027-03-12",
      checkOutDate: "2027-03-13",
    });
    const other = await checkIn(booking.id, checkInBody(twinRoom.id));
    expect(other.status).toBe(422);
    expect(JSON.stringify(await errorOf(other))).toContain("Choose a Deluxe Double room");
    const stale = await checkIn(booking.id, checkInBody(room.id, 3));
    expect(stale.status).toBe(409);
    expect((await errorOf(stale)).code).toBe("record_changed");
  });

  it("A room another booking holds on a remaining night is refused with the clash", async () => {
    now = at("2027-03-12", "16:00");
    const room = await addRoom(deluxe.id);
    const other = await addBooking(desk.id, {
      roomTypeId: deluxe.id,
      roomId: room.id,
      checkInDate: "2027-03-13",
      checkOutDate: "2027-03-15",
      fullName: "Daniel Mekonnen",
    });
    const booking = await addBooking(desk.id, {
      roomTypeId: deluxe.id,
      checkInDate: "2027-03-12",
      checkOutDate: "2027-03-14",
    });
    const response = await checkIn(booking.id, checkInBody(room.id));
    expect(response.status).toBe(409);
    expect((await errorOf(response)).details).toMatchObject({
      reason: "room_booked",
      clash: { id: other.id, guestName: "Daniel Mekonnen", checkInDate: "2027-03-13" },
    });
    // The rooms list leaves it out.
    const rooms = await dataOf<CheckInRoom[]>(
      await call("GET", `/api/v1/inn/bookings/${booking.id}/rooms`, desk.cookie),
    );
    expect(rooms.map((listed) => listed.id)).not.toContain(room.id);
  });

  it("Housekeeping may not check in", async () => {
    const room = await addRoom(deluxe.id);
    const booking = await addBooking(desk.id, {
      roomTypeId: deluxe.id,
      checkInDate: "2027-03-12",
      checkOutDate: "2027-03-13",
    });
    expect((await checkIn(booking.id, checkInBody(room.id), undefined, keeper.cookie)).status).toBe(
      403,
    );
    expect(
      (await call("GET", `/api/v1/inn/bookings/${booking.id}/rooms`, keeper.cookie)).status,
    ).toBe(403);
    expect((await checkIn(newId(), checkInBody(room.id))).status).toBe(404);
  });
});

describe("Check-out (4.3)", () => {
  it("Balance due: refused with the balance until it is paid", async () => {
    now = at("2027-03-12", "16:00");
    const room = await addRoom(deluxe.id);
    const booking = await addBooking(desk.id, {
      roomTypeId: deluxe.id,
      checkInDate: "2027-03-12",
      checkOutDate: "2027-03-13",
    });
    const stay = await checkInOk(booking.id, room.id, desk.cookie);
    now = at("2027-03-13", "10:00");
    const response = await checkOut(booking.id, stay.booking.version);
    expect(response.status).toBe(409);
    expect((await errorOf(response)).details).toEqual({ reason: "balance_due", balance: 350_000 });
    expect((await bookingOf(booking.id)).status).toBe("checked_in");
    expect(await roomStatus(room.id)).toBe("occupied");
  });

  it("Settled folio: checked out, the folio closed and the room dirty (After check-out)", async () => {
    now = at("2027-03-12", "16:00");
    const room = await addRoom(deluxe.id);
    const booking = await addBooking(desk.id, {
      roomTypeId: deluxe.id,
      checkInDate: "2027-03-12",
      checkOutDate: "2027-03-13",
    });
    const stay = await checkInOk(booking.id, room.id, desk.cookie);
    await settle(stay.folio.id, desk.id);

    now = at("2027-03-13", "10:30");
    const live = listen(["frontdesk", "housekeeping"]);
    const response = await checkOut(booking.id, stay.booking.version, "check-out-1");
    expect(response.status).toBe(200);
    const out = await dataOf<StayView>(response);
    expect(out.booking).toMatchObject({ status: "checked_out", checkOutDate: "2027-03-13" });
    expect(out.folio).toMatchObject({ status: "closed", balance: 0, closedAt: now.toISOString() });
    expect(await roomStatus(room.id)).toBe("dirty");
    expect(await bookingOf(booking.id)).toMatchObject({
      checkedOutById: desk.id,
      checkedOutAt: now,
    });
    expect(live.heard).toEqual(
      expect.arrayContaining([
        ["housekeeping", { type: "room.changed", id: room.id }],
        ["housekeeping", { type: "booking.changed", id: booking.id }],
        ["frontdesk", { type: "folio.changed", id: stay.folio.id }],
      ]),
    );
    live.stop();
    const [entry] = await entriesOf("booking.checked-out", booking.id);
    expect(entry).toMatchObject({
      before: { status: "checked_in", checkOutDate: "2027-03-13" },
      after: { status: "checked_out", room: room.number, checkOutDate: "2027-03-13" },
    });

    // A replay answers the same; without the key it is refused.
    const replay = await checkOut(booking.id, stay.booking.version, "check-out-1");
    expect(replay.status).toBe(200);
    expect(await entriesOf("booking.checked-out", booking.id)).toHaveLength(1);
    const again = await checkOut(booking.id, out.booking.version);
    expect(again.status).toBe(409);
    expect((await errorOf(again)).details).toEqual({ reason: "not_live" });
  });

  it("Early departure, leaving before the check-out time: no night for today, and the later nights are free", async () => {
    now = at("2027-03-12", "16:00");
    const room = await addRoom(deluxe.id);
    const booking = await addBooking(desk.id, {
      roomTypeId: deluxe.id,
      checkInDate: "2027-03-12",
      checkOutDate: "2027-03-15",
    });
    const stay = await checkInOk(booking.id, room.id, desk.cookie);
    await settle(stay.folio.id, desk.id);

    now = at("2027-03-13", "10:00");
    const response = await checkOut(booking.id, stay.booking.version);
    expect(response.status).toBe(200);
    const out = await dataOf<StayView>(response);
    expect(out.booking).toMatchObject({ checkInDate: "2027-03-12", checkOutDate: "2027-03-13" });
    expect((await nightsOf(stay.folio.id)).map(({ night }) => night)).toEqual(["2027-03-12"]);
    // The nights of 13 and 14 March are free: another stay can hold the room then.
    await expect(
      addBooking(desk.id, {
        roomTypeId: deluxe.id,
        roomId: room.id,
        checkInDate: "2027-03-13",
        checkOutDate: "2027-03-15",
      }),
    ).resolves.toBeTruthy();
  });

  it("Check-out after the check-out time posts the night in progress first", async () => {
    now = at("2027-03-12", "16:00");
    const room = await addRoom(deluxe.id);
    const booking = await addBooking(desk.id, {
      roomTypeId: deluxe.id,
      checkInDate: "2027-03-12",
      checkOutDate: "2027-03-15",
    });
    const stay = await checkInOk(booking.id, room.id, desk.cookie);
    await settle(stay.folio.id, desk.id);
    // 13 March at 12:00: the night of the 13th has begun, and the job has not run.
    now = at("2027-03-13", "12:00");
    const live = listen(["frontdesk"]);
    const response = await checkOut(booking.id, stay.booking.version);
    expect(response.status).toBe(409);
    expect((await errorOf(response)).details).toEqual({ reason: "balance_due", balance: 350_000 });
    // The night stays posted, with its signal, though check-out was refused.
    expect((await nightsOf(stay.folio.id)).map(({ night }) => night)).toEqual([
      "2027-03-12",
      "2027-03-13",
    ]);
    expect(live.heard).toContainEqual(["frontdesk", { type: "folio.changed", id: stay.folio.id }]);
    live.stop();
  });

  it("Charge still waiting: refused while a Telebirr charge waits on the folio", async () => {
    now = at("2027-03-12", "16:00");
    const room = await addRoom(deluxe.id);
    const booking = await addBooking(desk.id, {
      roomTypeId: deluxe.id,
      checkInDate: "2027-03-12",
      checkOutDate: "2027-03-13",
    });
    const stay = await checkInOk(booking.id, room.id, desk.cookie);
    await settle(stay.folio.id, desk.id);
    const charge = await db.gatewayCharge.create({
      data: {
        provider: "simulated",
        method: "telebirr",
        folioId: stay.folio.id,
        amount: 100_000,
        phoneMasked: "09•••••123",
        txRef: `test-${newId()}`,
        requestedById: desk.id,
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });
    now = at("2027-03-13", "10:00");
    const response = await checkOut(booking.id, stay.booking.version);
    expect(response.status).toBe(409);
    expect((await errorOf(response)).details).toMatchObject({
      reason: "charge_pending",
      charge: { id: charge.id, method: "telebirr", amount: 100_000 },
    });
    expect((await bookingOf(booking.id)).status).toBe("checked_in");

    await db.gatewayCharge.update({ where: { id: charge.id }, data: { status: "cancelled" } });
    expect((await checkOut(booking.id, stay.booking.version)).status).toBe(200);
  });
});

describe("The departure (4.4)", () => {
  it("Extend into a free night: the stay ends later, and the extra night waits until it begins", async () => {
    now = at("2027-03-12", "16:00");
    const room = await addRoom(deluxe.id);
    const booking = await addBooking(desk.id, {
      roomTypeId: deluxe.id,
      checkInDate: "2027-03-12",
      checkOutDate: "2027-03-14",
    });
    const stay = await checkInOk(booking.id, room.id, desk.cookie);
    now = at("2027-03-13", "16:00");
    const live = listen(["frontdesk", "housekeeping"]);
    const response = await departure(booking.id, "2027-03-15", stay.booking.version);
    expect(response.status).toBe(200);
    const after = await dataOf<BookingWithContactView>(response);
    expect(after).toMatchObject({ checkOutDate: "2027-03-15", nights: 3 });
    expect(live.heard).toContainEqual([
      "housekeeping",
      { type: "booking.changed", id: booking.id },
    ]);
    live.stop();
    const [entry] = await entriesOf("booking.departure-changed", booking.id);
    expect(entry).toMatchObject({
      before: { checkOutDate: "2027-03-14" },
      after: { checkOutDate: "2027-03-15" },
    });
    // The night of the 13th was due; nothing is charged for the 14th yet, and
    // check-out on the 15th at 10:00 posts it.
    expect((await nightsOf(stay.folio.id)).map(({ night }) => night)).toEqual([
      "2027-03-12",
      "2027-03-13",
    ]);
    now = at("2027-03-15", "10:00");
    const out = await checkOut(booking.id, after.version);
    expect(out.status).toBe(409);
    expect((await nightsOf(stay.folio.id)).map(({ night }) => night)).toEqual([
      "2027-03-12",
      "2027-03-13",
      "2027-03-14",
    ]);
  });

  it("An overdue stay extended into the night in progress is charged it at once", async () => {
    now = at("2027-03-12", "16:00");
    const room = await addRoom(deluxe.id);
    const booking = await addBooking(desk.id, {
      roomTypeId: deluxe.id,
      checkInDate: "2027-03-12",
      checkOutDate: "2027-03-13",
    });
    const stay = await checkInOk(booking.id, room.id, desk.cookie);
    now = at("2027-03-13", "12:00");
    const response = await departure(booking.id, "2027-03-14", stay.booking.version);
    expect(response.status).toBe(200);
    expect((await nightsOf(stay.folio.id)).map(({ night }) => night)).toEqual([
      "2027-03-12",
      "2027-03-13",
    ]);
  });

  it("Room booked after the stay: the extension is refused and a move is offered", async () => {
    now = at("2027-03-12", "16:00");
    const room = await addRoom(deluxe.id);
    const free = await addRoom(twin.id);
    const dirty = await addRoom(deluxe.id, "dirty");
    const booking = await addBooking(desk.id, {
      roomTypeId: deluxe.id,
      checkInDate: "2027-03-12",
      checkOutDate: "2027-03-14",
    });
    const stay = await checkInOk(booking.id, room.id, desk.cookie);
    const next = await addBooking(desk.id, {
      roomTypeId: deluxe.id,
      roomId: room.id,
      checkInDate: "2027-03-14",
      checkOutDate: "2027-03-16",
      fullName: "Sara Johnson",
    });
    const response = await departure(booking.id, "2027-03-15", stay.booking.version);
    expect(response.status).toBe(409);
    const details = (await errorOf(response)).details as {
      reason: string;
      clash: unknown;
      moveTo: { id: string; number: string; roomType: { name: string } }[];
    };
    expect(details).toMatchObject({
      reason: "room_booked",
      clash: { id: next.id, guestName: "Sara Johnson", checkInDate: "2027-03-14" },
    });
    const offered = details.moveTo.map((offer) => offer.id);
    expect(offered).toContain(free.id);
    expect(offered).not.toContain(room.id);
    expect(offered).not.toContain(dirty.id);
    expect(details.moveTo.find((offer) => offer.id === free.id)).toMatchObject({
      number: free.number,
      roomType: { id: twin.id, name: "Twin" },
    });
    expect(dateOf((await bookingOf(booking.id)).checkOutDate)).toBe("2027-03-14");

    // The offered move takes the departure along.
    const moved = await move(booking.id, {
      roomId: free.id,
      rate: "keep",
      checkOutDate: "2027-03-15",
      version: stay.booking.version,
    });
    expect(moved.status).toBe(200);
    expect(await dataOf<BookingWithContactView>(moved)).toMatchObject({
      room: { id: free.id },
      checkOutDate: "2027-03-15",
      roomType: { id: deluxe.id },
    });
  });

  it("Earlier: the nights after the new date are freed; a date before tonight is refused", async () => {
    now = at("2027-03-12", "16:00");
    const room = await addRoom(deluxe.id);
    const booking = await addBooking(desk.id, {
      roomTypeId: deluxe.id,
      checkInDate: "2027-03-12",
      checkOutDate: "2027-03-16",
    });
    const stay = await checkInOk(booking.id, room.id, desk.cookie);
    const past = await departure(booking.id, "2027-03-12", stay.booking.version);
    expect(past.status).toBe(422);
    expect(JSON.stringify(await errorOf(past))).toContain("checkOutDate");
    const tooLong = await departure(booking.id, "2027-05-12", stay.booking.version);
    expect(tooLong.status).toBe(422);

    const response = await departure(booking.id, "2027-03-14", stay.booking.version);
    expect(response.status).toBe(200);
    expect(await dataOf<BookingWithContactView>(response)).toMatchObject({
      checkOutDate: "2027-03-14",
    });
    await expect(
      addBooking(desk.id, {
        roomTypeId: deluxe.id,
        roomId: room.id,
        checkInDate: "2027-03-14",
        checkOutDate: "2027-03-16",
      }),
    ).resolves.toBeTruthy();
    const stale = await departure(booking.id, "2027-03-13", stay.booking.version);
    expect(stale.status).toBe(409);
    expect((await errorOf(stale)).code).toBe("record_changed");
  });

  it("A booking not checked in has no departure change", async () => {
    const booking = await addBooking(desk.id, {
      roomTypeId: deluxe.id,
      checkInDate: "2027-03-20",
      checkOutDate: "2027-03-21",
    });
    const response = await departure(booking.id, "2027-03-22", 0);
    expect(response.status).toBe(409);
    expect((await errorOf(response)).details).toEqual({ reason: "not_checked_in" });
  });
});

describe("Moves (4.5)", () => {
  it("Guest moves (After a move): the new room is occupied, the old one dirty, the folio unchanged", async () => {
    now = at("2027-03-12", "16:00");
    const r104 = await addRoom(deluxe.id);
    const r201 = await addRoom(deluxe.id);
    const booking = await addBooking(desk.id, {
      roomTypeId: deluxe.id,
      checkInDate: "2027-03-12",
      checkOutDate: "2027-03-14",
    });
    const stay = await checkInOk(booking.id, r104.id, desk.cookie);
    now = at("2027-03-13", "15:00");
    const lines = await db.folioLine.findMany({ where: { folioId: stay.folio.id } });
    const live = listen(["frontdesk", "housekeeping"]);
    const response = await move(booking.id, {
      roomId: r201.id,
      reason: "Air conditioning",
      version: stay.booking.version,
    });
    expect(response.status).toBe(200);
    const after = await dataOf<BookingWithContactView>(response);
    expect(after).toMatchObject({ room: { id: r201.id }, folioId: stay.folio.id });
    expect(await roomStatus(r104.id)).toBe("dirty");
    expect(await roomStatus(r201.id)).toBe("occupied");
    // The night of the 13th was due and is posted; the earlier lines are untouched.
    const linesAfter = await db.folioLine.findMany({
      where: { folioId: stay.folio.id },
      orderBy: { id: "asc" },
    });
    expect(linesAfter.slice(0, lines.length)).toEqual(lines);
    expect(await db.roomMove.findMany({ where: { bookingId: booking.id } })).toMatchObject([
      { fromRoomId: r104.id, toRoomId: r201.id, reason: "Air conditioning", actorId: desk.id },
    ]);
    expect(live.heard).toEqual(
      expect.arrayContaining([
        ["housekeeping", { type: "room.changed", id: r104.id }],
        ["housekeeping", { type: "room.changed", id: r201.id }],
        ["frontdesk", { type: "folio.changed", id: stay.folio.id }],
        ["frontdesk", { type: "booking.changed", id: booking.id }],
      ]),
    );
    live.stop();
    const [entry] = await entriesOf("booking.moved", booking.id);
    expect(entry).toMatchObject({
      before: { room: r104.number, roomId: r104.id },
      after: { room: r201.number, roomId: r201.id, rate: "same", reason: "Air conditioning" },
    });
  });

  it("Move to another type, keeping the rate: later nights post at the Twin rate", async () => {
    now = at("2027-03-12", "16:00");
    const twinRoom = await addRoom(twin.id);
    const deluxeRoom = await addRoom(deluxe.id);
    const booking = await addBooking(desk.id, {
      roomTypeId: twin.id,
      checkInDate: "2027-03-12",
      checkOutDate: "2027-03-15",
    });
    const stay = await checkInOk(booking.id, twinRoom.id, desk.cookie);
    const response = await move(booking.id, {
      roomId: deluxeRoom.id,
      rate: "keep",
      version: stay.booking.version,
    });
    expect(response.status).toBe(200);
    expect(await dataOf<BookingWithContactView>(response)).toMatchObject({
      room: { id: deluxeRoom.id },
      roomType: { id: twin.id },
    });
    now = at("2027-03-14", "10:00");
    await checkOut(booking.id, await versionOf(booking.id));
    expect(await nightsOf(stay.folio.id)).toMatchObject([
      { night: "2027-03-12", amount: 280_000 },
      { night: "2027-03-13", amount: 280_000 },
    ]);
    const [entry] = await entriesOf("booking.moved", booking.id);
    expect(entry?.after).toMatchObject({ rate: "keep", roomType: "Twin" });
  });

  it("Move to another type at the new room's rate", async () => {
    now = at("2027-03-12", "16:00");
    const twinRoom = await addRoom(twin.id);
    const deluxeRoom = await addRoom(deluxe.id);
    const booking = await addBooking(desk.id, {
      roomTypeId: twin.id,
      checkInDate: "2027-03-12",
      checkOutDate: "2027-03-15",
    });
    const stay = await checkInOk(booking.id, twinRoom.id, desk.cookie);
    const response = await move(booking.id, {
      roomId: deluxeRoom.id,
      rate: "new",
      version: stay.booking.version,
    });
    expect(response.status).toBe(200);
    expect(await dataOf<BookingWithContactView>(response)).toMatchObject({
      roomType: { id: deluxe.id },
    });
    now = at("2027-03-13", "12:00");
    await checkOut(booking.id, await versionOf(booking.id));
    expect(await nightsOf(stay.folio.id)).toMatchObject([
      { night: "2027-03-12", amount: 280_000 },
      { night: "2027-03-13", amount: 350_000 },
    ]);
  });

  it("A room that is not ready, the same room or a stale version is refused, and nothing moves", async () => {
    now = at("2027-03-12", "16:00");
    const room = await addRoom(deluxe.id);
    const cleaning = await addRoom(deluxe.id, "cleaning");
    const booking = await addBooking(desk.id, {
      roomTypeId: deluxe.id,
      checkInDate: "2027-03-12",
      checkOutDate: "2027-03-14",
    });
    const stay = await checkInOk(booking.id, room.id, desk.cookie);
    const notReady = await move(booking.id, { roomId: cleaning.id, version: stay.booking.version });
    expect(notReady.status).toBe(409);
    expect(await errorOf(notReady)).toMatchObject({
      message: "Room is not ready",
      details: { reason: "room_not_ready", status: "cleaning" },
    });
    const same = await move(booking.id, { roomId: room.id, version: stay.booking.version });
    expect(same.status).toBe(422);
    const ready = await addRoom(deluxe.id);
    const stale = await move(booking.id, { roomId: ready.id, version: stay.booking.version + 1 });
    expect(stale.status).toBe(409);
    expect((await errorOf(stale)).code).toBe("record_changed");
    expect(await roomStatus(room.id)).toBe("occupied");
    expect(await roomStatus(ready.id)).toBe("ready");
    expect(await db.roomMove.count({ where: { bookingId: booking.id } })).toBe(0);
  });

  it("A move to a type with no room left on a remaining night is refused with `no_room_free`", async () => {
    now = at("2027-03-12", "16:00");
    const suite = await addRoomType("Suite", 550_000);
    const suiteRoom = await addRoom(suite.id);
    const room = await addRoom(deluxe.id);
    // A Suite booking by type holds the only Suite on the 13th.
    await addBooking(desk.id, {
      roomTypeId: suite.id,
      checkInDate: "2027-03-13",
      checkOutDate: "2027-03-14",
      fullName: "Robel Girma",
    });
    const booking = await addBooking(desk.id, {
      roomTypeId: deluxe.id,
      checkInDate: "2027-03-12",
      checkOutDate: "2027-03-14",
    });
    const stay = await checkInOk(booking.id, room.id, desk.cookie);
    const response = await move(booking.id, {
      roomId: suiteRoom.id,
      version: stay.booking.version,
    });
    expect(response.status).toBe(409);
    expect((await errorOf(response)).details).toEqual({
      reason: "no_room_free",
      nights: ["2027-03-13"],
    });
  });
});

const dateOf = (value: Date) => value.toISOString().slice(0, 10);
