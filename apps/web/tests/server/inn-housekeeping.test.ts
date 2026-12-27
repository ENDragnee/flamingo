import type { HousekeepingBoard, RealtimeEvent, RoomStatus, RoomView } from "@waldo/contracts";
import { userTopic } from "@waldo/contracts";
import { newId } from "@waldo/shared";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { clock } from "@/server/clock";
import { db } from "@/server/db";
import { putFlag, signedInStaff } from "./helpers";
import { call, dataOf, errorOf, listen } from "./service-helpers";

/**
 * Housekeeping (FEATURE-0607, tasks 7.1 to 7.4; housekeeping spec;
 * EPIC-06/D20, D23) through the mounted `/api` route, against a real
 * database, with a fixed clock. Rooms and bookings are other features', so
 * they are written straight to the database here.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** An instant on the venue's clock in Addis Ababa (UTC+3), the inn's default timezone. */
const at = (local: string) => new Date(`${local}:00+03:00`);
/** 15:00 on 27 December: `today` and `currentNight` are both 2026-12-27 (D3). */
const NOW = "2026-12-27T15:00";
beforeEach(() => {
  vi.spyOn(clock, "now").mockReturnValue(at(NOW));
});

const admin = await signedInStaff("admin", "hk-boss@example.et");
const desk = await signedInStaff("front_desk", "hk-desk@example.et");
const otherDesk = await signedInStaff("front_desk", "hk-desk2@example.et");
const goneDesk = await signedInStaff("front_desk", "hk-gone@example.et");
const maid = await signedInStaff("housekeeping", "hk-hana@example.et");
const waiter = await signedInStaff("waiter", "hk-waiter@example.et");
await db.user.update({ where: { id: maid.id }, data: { name: "Hana Girma" } });
await db.user.update({ where: { id: goneDesk.id }, data: { banned: true } });

const deluxe = await db.roomType.create({
  data: { name: "Deluxe Double", maxGuests: 3, nightlyRate: 360_000 },
});
const standard = await db.roomType.create({
  data: { name: "Standard", maxGuests: 2, nightlyRate: 240_000 },
});

let floorOf = 1;
async function addRoom(
  number: string,
  status: RoomStatus = "ready",
  { roomTypeId = deluxe.id, note = null }: { roomTypeId?: string; note?: string | null } = {},
) {
  return db.room.create({
    data: {
      number,
      floor: floorOf,
      roomTypeId,
      status,
      outOfOrderNote: status === "out_of_order" ? (note ?? "Broken") : null,
    },
  });
}

/** A booking written straight to the database: `booked`, or `checked_in` with its stamps. */
async function book({
  roomId = null,
  roomTypeId = deluxe.id,
  from = "2026-12-27",
  to = "2026-12-29",
  fullName = "Yonas Kebede",
  status = "booked",
}: {
  roomId?: string | null;
  roomTypeId?: string;
  from?: string;
  to?: string;
  fullName?: string;
  status?: "booked" | "checked_in";
} = {}) {
  const guest = await db.guest.create({
    data: { fullName, surname: fullName.split(" ").at(-1)!, phone: "+251911223344" },
  });
  return db.booking.create({
    data: {
      id: newId(),
      guestId: guest.id,
      roomTypeId,
      roomId,
      guests: 2,
      checkInDate: new Date(`${from}T00:00:00Z`),
      checkOutDate: new Date(`${to}T00:00:00Z`),
      status,
      createdById: desk.id,
      ...(status === "checked_in" && { checkedInAt: at(NOW), checkedInById: desk.id }),
    },
  });
}

const change = (
  roomId: string,
  body: { to: string; note?: string; version: number },
  cookie = maid.cookie,
) => call("POST", `/api/v1/inn/rooms/${roomId}/status`, cookie, body);

async function changed(
  roomId: string,
  body: { to: string; note?: string; version: number },
  cookie = maid.cookie,
) {
  const response = await change(roomId, body, cookie);
  expect(response.status).toBe(200);
  return dataOf<RoomView>(response);
}

const logOf = (roomId: string) =>
  db.roomStatusLog.findMany({ where: { roomId }, orderBy: { id: "asc" } });

describe("POST /inn/rooms/{id}/status", () => {
  it("Room cleaned: dirty, cleaning, then ready, each logged and signalled", async () => {
    const room = await addRoom("104", "dirty");
    const { heard, stop } = listen(["frontdesk", "housekeeping"]);
    const cleaning = await changed(room.id, { to: "cleaning", version: 0 });
    expect(cleaning).toMatchObject({ status: "cleaning", version: 1, number: "104" });
    const ready = await changed(room.id, { to: "ready", version: 1 });
    stop();
    expect(ready).toMatchObject({ status: "ready", version: 2, outOfOrderNote: null });

    expect(await logOf(room.id)).toMatchObject([
      { from: "dirty", to: "cleaning", actorId: maid.id, note: null },
      { from: "cleaning", to: "ready", actorId: maid.id, note: null },
    ]);
    // D23: `room.changed` on both topics, once per change.
    const event: RealtimeEvent = { type: "room.changed", id: room.id };
    expect(heard).toEqual([
      ["frontdesk", event],
      ["housekeeping", event],
      ["frontdesk", event],
      ["housekeeping", event],
    ]);
  });

  it("Skipping a step: a dirty room cannot be marked ready", async () => {
    const room = await addRoom("105", "dirty");
    const response = await change(room.id, { to: "ready", version: 0 });
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      code: "conflict",
      message: "That is not the room's next step",
      details: { reason: "not_allowed_now", status: "dirty" },
    });
    expect(await logOf(room.id)).toEqual([]);
    // Nor can a ready room start cleaning, or a dirty room be "fixed".
    const ready = await addRoom("106");
    expect((await errorOf(await change(ready.id, { to: "cleaning", version: 0 }))).details).toEqual(
      { reason: "not_allowed_now", status: "ready" },
    );
    expect((await errorOf(await change(room.id, { to: "dirty", version: 0 }))).details).toEqual({
      reason: "not_allowed_now",
      status: "dirty",
    });
  });

  it("Not allowed: a waiter cannot change a room, and front desk cannot clean", async () => {
    const room = await addRoom("107", "dirty");
    for (const body of [
      { to: "cleaning", version: 0 },
      { to: "out_of_order", note: "Leak", version: 0 },
      // Refused before the body is read.
      {},
    ]) {
      const response = await call(
        "POST",
        `/api/v1/inn/rooms/${room.id}/status`,
        waiter.cookie,
        body,
      );
      expect(response.status).toBe(403);
      expect((await errorOf(response)).code).toBe("forbidden");
    }
    const response = await change(room.id, { to: "cleaning", version: 0 }, desk.cookie);
    expect(response.status).toBe(403);
    expect(await logOf(room.id)).toEqual([]);
    expect((await db.room.findUniqueOrThrow({ where: { id: room.id } })).status).toBe("dirty");
  });

  it("Broken shower: out of order with its note, from ready, dirty or cleaning", async () => {
    const room = await addRoom("201");
    const broken = await changed(room.id, {
      to: "out_of_order",
      note: "  Shower leaking ",
      version: 0,
    });
    expect(broken).toMatchObject({ status: "out_of_order", outOfOrderNote: "Shower leaking" });
    expect(await logOf(room.id)).toMatchObject([
      { from: "ready", to: "out_of_order", note: "Shower leaking", actorId: maid.id },
    ]);

    // Front desk holds `inn.room.out-of-order` too (D22).
    const dirty = await addRoom("202", "dirty");
    expect(
      await changed(dirty.id, { to: "out_of_order", note: "Electrical", version: 0 }, desk.cookie),
    ).toMatchObject({ status: "out_of_order", outOfOrderNote: "Electrical" });
    const cleaning = await addRoom("203", "cleaning");
    expect(
      await changed(cleaning.id, { to: "out_of_order", note: "Window", version: 0 }),
    ).toMatchObject({ status: "out_of_order" });
  });

  it("needs a note to take a room out of order, of at most 200 characters", async () => {
    const room = await addRoom("204");
    const none = await change(room.id, { to: "out_of_order", version: 0 });
    expect(none.status).toBe(422);
    expect((await errorOf(none)).details?.fields).toEqual([
      { field: "note", messages: ["Say what is wrong"] },
    ]);
    const blank = await change(room.id, { to: "out_of_order", note: "   ", version: 0 });
    expect(blank.status).toBe(422);
    const long = await change(room.id, { to: "out_of_order", note: "x".repeat(201), version: 0 });
    expect(long.status).toBe(422);
    expect((await db.room.findUniqueOrThrow({ where: { id: room.id } })).status).toBe("ready");
  });

  it("Occupied room: front desk cannot take an occupied room out of order", async () => {
    const room = await addRoom("205", "occupied");
    const response = await change(
      room.id,
      { to: "out_of_order", note: "Leak", version: 0 },
      desk.cookie,
    );
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      message: "The room is occupied",
      details: { reason: "room_occupied", status: "occupied" },
    });
    // Nor does housekeeping move it: `occupied` is left only by check-out and moves.
    const cleaning = await change(room.id, { to: "cleaning", version: 0 });
    expect((await errorOf(cleaning)).details).toMatchObject({ reason: "not_allowed_now" });
    expect(await logOf(room.id)).toEqual([]);
  });

  it("Fixed: an out-of-order room goes back to dirty and its note is cleared", async () => {
    const room = await addRoom("206", "out_of_order", { note: "Shower leaking" });
    const fixed = await changed(room.id, { to: "dirty", version: 0 });
    expect(fixed).toMatchObject({ status: "dirty", outOfOrderNote: null, version: 1 });
    expect(await logOf(room.id)).toMatchObject([{ from: "out_of_order", to: "dirty" }]);
    // Then it is cleaned as any dirty room.
    expect(await changed(room.id, { to: "cleaning", version: 1 })).toMatchObject({
      status: "cleaning",
    });
  });

  it("is version-checked: a stale screen gets record_changed and nothing is logged", async () => {
    const room = await addRoom("207", "dirty");
    await changed(room.id, { to: "cleaning", version: 0 });
    const stale = await change(
      room.id,
      { to: "out_of_order", note: "Leak", version: 0 },
      desk.cookie,
    );
    expect(stale.status).toBe(409);
    expect((await errorOf(stale)).code).toBe("record_changed");
    expect(await logOf(room.id)).toHaveLength(1);
  });

  it("answers not_found for no such room, a removed room or an id that is not one", async () => {
    expect((await change(newId(), { to: "cleaning", version: 0 })).status).toBe(404);
    expect((await change("104", { to: "cleaning", version: 0 })).status).toBe(404);
    const removed = await addRoom("208", "dirty");
    await db.room.update({ where: { id: removed.id }, data: { removedAt: at(NOW) } });
    expect((await change(removed.id, { to: "cleaning", version: 0 })).status).toBe(404);
  });
});

describe("Ready for an arrival", () => {
  const notices = (bookingId: string) =>
    db.notification.findMany({
      where: { kind: "room_ready_for_arrival", entityId: bookingId },
      orderBy: { recipientId: "asc" },
    });

  it("tells every active holder of inn.booking.manage when the arrival's room becomes ready", async () => {
    floorOf = 3;
    const room = await addRoom("301", "cleaning");
    const yonas = await book({ roomId: room.id });
    const { heard, stop } = listen([
      userTopic(desk.id),
      userTopic(otherDesk.id),
      userTopic(admin.id),
      userTopic(maid.id),
      userTopic(goneDesk.id),
    ]);
    await changed(room.id, { to: "ready", version: 0 });
    stop();

    const sent = await notices(yonas.id);
    expect(sent.map((notice) => notice.recipientId).sort()).toEqual(
      [admin.id, desk.id, otherDesk.id].sort(),
    );
    for (const notice of sent) {
      expect(notice).toMatchObject({
        title: "Room 301 is ready for Yonas Kebede",
        href: `/bookings/${yonas.id}`,
        entityType: "booking",
        entityId: yonas.id,
      });
    }
    expect(heard.map(([topic, event]) => [topic, event.type]).sort()).toEqual(
      [
        [userTopic(admin.id), "notification.changed"],
        [userTopic(desk.id), "notification.changed"],
        [userTopic(otherDesk.id), "notification.changed"],
      ].sort(),
    );
  });

  it("tells a late arrival's front desk too: booked from yesterday and still to come", async () => {
    const room = await addRoom("302", "cleaning");
    const late = await book({ roomId: room.id, from: "2026-12-26", fullName: "Martha Tadesse" });
    await changed(room.id, { to: "ready", version: 0 });
    expect((await notices(late.id)).map((notice) => notice.title)).toContain(
      "Room 302 is ready for Martha Tadesse",
    );
  });

  it("tells no one when the room's booking arrives later, or when no booking has the room", async () => {
    const room = await addRoom("303", "cleaning");
    const later = await book({ roomId: room.id, from: "2026-12-28", to: "2026-12-30" });
    await changed(room.id, { to: "ready", version: 0 });
    expect(await notices(later.id)).toEqual([]);

    const empty = await addRoom("304", "cleaning");
    const before = await db.notification.count({ where: { kind: "room_ready_for_arrival" } });
    await changed(empty.id, { to: "ready", version: 0 });
    expect(await db.notification.count({ where: { kind: "room_ready_for_arrival" } })).toBe(before);
  });

  it("is sent only for ready: a room taken out of order tells no one", async () => {
    const room = await addRoom("305");
    const guest = await book({ roomId: room.id, fullName: "Sara Johnson" });
    await changed(room.id, { to: "out_of_order", note: "Leak", version: 0 });
    expect(await notices(guest.id)).toEqual([]);
  });
});

describe("GET /inn/housekeeping", () => {
  const board = async (cookie = maid.cookie) => {
    const response = await call("GET", "/api/v1/inn/housekeeping", cookie);
    expect(response.status).toBe(200);
    return dataOf<HousekeepingBoard>(response);
  };

  it("groups every live room by status, arrivals today first, with who changed it last", async () => {
    // Start from an empty inn: earlier tests' rooms are removed.
    await db.room.updateMany({ where: { removedAt: null }, data: { removedAt: at(NOW) } });
    floorOf = 1;
    const r103 = await addRoom("103", "dirty");
    const r104 = await addRoom("104", "dirty");
    const r110 = await addRoom("110", "dirty");
    const r106 = await addRoom("106", "cleaning");
    const r101 = await addRoom("101", "occupied", { roomTypeId: standard.id });
    const r205 = await addRoom("205", "out_of_order", { note: "Plumbing: shower is leaking" });
    const r202 = await addRoom("202");
    const r201 = await addRoom("201");
    await book({ roomId: r104.id, fullName: "Yonas Kebede" });
    await book({ roomId: r202.id, from: "2026-12-26", fullName: "Martha Tadesse" });
    await book({ roomId: r110.id, from: "2026-12-28", to: "2026-12-30" });
    await book({
      roomId: r101.id,
      from: "2026-12-26",
      status: "checked_in",
      roomTypeId: standard.id,
    });
    // Housekeeping started 106 at 14:10.
    vi.spyOn(clock, "now").mockReturnValue(at("2026-12-27T14:10"));
    await db.roomStatusLog.create({
      data: {
        roomId: r106.id,
        from: "dirty",
        to: "cleaning",
        actorId: maid.id,
        at: at("2026-12-27T14:10"),
      },
    });

    const view = await board();
    expect(view.today).toBe("2026-12-27");
    const numbers = view.groups.map(({ status, rooms }) => [
      status,
      rooms.map((room) => room.number),
    ]);
    expect(numbers).toEqual([
      ["dirty", ["104", "103", "110"]],
      ["cleaning", ["106"]],
      ["ready", ["202", "201"]],
      ["out_of_order", ["205"]],
      ["occupied", ["101"]],
    ]);
    const rooms = view.groups.flatMap((group) => group.rooms);
    const room = (id: string) => rooms.find((row) => row.id === id)!;
    expect(room(r104.id)).toMatchObject({ arrivalToday: true, lastChange: null, version: 0 });
    expect(room(r103.id).arrivalToday).toBe(false);
    // A booking that starts tomorrow is not today's arrival.
    expect(room(r110.id).arrivalToday).toBe(false);
    expect(room(r202.id).arrivalToday).toBe(true);
    expect(room(r205.id)).toMatchObject({
      outOfOrderNote: "Plumbing: shower is leaking",
      roomType: { id: deluxe.id, name: "Deluxe Double" },
      floor: 1,
    });
    expect(room(r106.id).lastChange).toEqual({
      at: at("2026-12-27T14:10").toISOString(),
      by: "Hana",
    });
    expect(room(r201.id).arrivalToday).toBe(false);
  });

  it("shows the latest change once a room changes again", async () => {
    const rooms = (await board()).groups.flatMap((group) => group.rooms);
    const r104 = rooms.find((room) => room.number === "104")!;
    await changed(
      r104.id,
      { to: "out_of_order", note: "Lock", version: r104.version },
      desk.cookie,
    );
    const after = (await board()).groups.find((group) => group.status === "out_of_order")!;
    expect(after.rooms.map((room) => room.number)).toEqual(["104", "205"]);
    // The log row's time is the database's own (`RoomStatusLog.at`), not the test clock.
    expect(after.rooms[0]!.lastChange).toMatchObject({ by: "hk-desk" });
    const [latest] = await db.roomStatusLog.findMany({
      where: { roomId: r104.id },
      orderBy: { id: "desc" },
      take: 1,
    });
    expect(after.rooms[0]!.lastChange?.at).toBe(latest!.at.toISOString());
  });

  it("Arrivals with no room yet: counted per type", async () => {
    await book({ fullName: "Bereket Solomon" });
    await book({ fullName: "Abel Tesfaye", from: "2026-12-26" });
    await book({ roomTypeId: standard.id, fullName: "Selam Haile" });
    // Not today's: tomorrow's, and one whose stay has passed.
    await book({ from: "2026-12-28", to: "2026-12-29" });
    await book({ from: "2026-12-25", to: "2026-12-27" });
    expect((await board()).waiting).toEqual([
      { roomType: { id: deluxe.id, name: "Deluxe Double" }, count: 2 },
      { roomType: { id: standard.id, name: "Standard" }, count: 1 },
    ]);
  });

  it("Housekeeping views the rooms: arrivals are marked without the guest's name, phone or ID", async () => {
    const response = await call("GET", "/api/v1/inn/housekeeping", maid.cookie);
    const text = await response.text();
    for (const name of ["Yonas", "Kebede", "Martha", "Bereket", "+251911223344"]) {
      expect(text).not.toContain(name);
    }
    expect(text).toContain('"arrivalToday":true');
  });

  it("is for inn.room.clean or inn.room.view: housekeeping, front desk and admin, not a waiter", async () => {
    await board(maid.cookie);
    await board(desk.cookie);
    await board(admin.cookie);
    const response = await call("GET", "/api/v1/inn/housekeeping", waiter.cookie);
    expect(response.status).toBe(403);
  });
});

describe("Inn off", () => {
  it("refuses both routes with module-off while the inn flag is off", async () => {
    const room = await addRoom("901", "dirty");
    expect((await putFlag("inn", { defaultValue: false }, admin.cookie)).status).toBe(200);
    try {
      for (const cookie of [maid.cookie, desk.cookie]) {
        const read = await call("GET", "/api/v1/inn/housekeeping", cookie);
        expect(read.status).toBe(403);
        const write = await change(room.id, { to: "cleaning", version: 0 }, cookie);
        expect(write.status).toBe(403);
      }
    } finally {
      expect((await putFlag("inn", { defaultValue: true, version: 0 }, admin.cookie)).status).toBe(
        200,
      );
    }
    expect((await change(room.id, { to: "cleaning", version: 0 })).status).toBe(200);
  });
});
