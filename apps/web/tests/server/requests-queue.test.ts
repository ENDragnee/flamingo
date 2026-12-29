import type {
  RealtimeEvent,
  RealtimeTopic,
  RequestDetailView,
  RequestList,
  RequestView,
} from "@waldo/contracts";
import { newId } from "@waldo/shared";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { guard } from "@/server/auth";
import { db } from "@/server/db";
import { realtime } from "@/server/realtime";
import { auditEntries, putFlag, signedInStaff } from "./helpers";
import { addBooking, addRoom } from "./inn-stays-helpers";
import { addisInstant, localDate } from "./lounge-booking-helpers";
import { call, dataOf, errorOf } from "./service-helpers";
import { addSection, addTable, reserve } from "./venue-helpers";

/**
 * The request queue, one request and decline (FEATURE-0803; booking-requests
 * spec, EPIC-08/D9, D10, D13 to D16) through the mounted `/api` route,
 * against a real database. Requests are written straight to the database:
 * the forms are FEATURE-0802's. Each test starts with no requests.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "queue-admin@example.et");
const desk = await signedInStaff("front_desk", "queue-desk@example.et");
const otherDesk = await signedInStaff("front_desk", "queue-desk-two@example.et");
const waiter = await signedInStaff("waiter", "queue-waiter@example.et");

const heard: [RealtimeTopic, RealtimeEvent][] = [];
realtime.memory!.subscribe(["requests"], (topic, event) => heard.push([topic, event]));

beforeEach(async () => {
  heard.length = 0;
  await db.bookingRequest.deleteMany();
});

const dbDate = (date: string) => new Date(`${date}T00:00:00.000Z`);

/** An open room request, `[checkIn, checkOut)` in local dates. */
function roomRequest(fields: {
  checkIn: string;
  checkOut: string;
  guests?: number;
  roomTypeId?: string;
  guestName?: string;
  note?: string;
  createdAt?: Date;
}) {
  return db.bookingRequest.create({
    data: {
      kind: "room",
      guestName: fields.guestName ?? "Abebe Kebede",
      phone: "+251911234567",
      partySize: fields.guests ?? 2,
      checkInDate: dbDate(fields.checkIn),
      checkOutDate: dbDate(fields.checkOut),
      roomTypeId: fields.roomTypeId ?? null,
      note: fields.note ?? null,
      ...(fields.createdAt && { createdAt: fields.createdAt }),
    },
  });
}

/** An open lounge request starting at `startsAt`. */
function loungeRequest(fields: {
  startsAt: Date | string;
  partySize?: number;
  sectionId?: string;
  guestName?: string;
  note?: string;
  createdAt?: Date;
}) {
  return db.bookingRequest.create({
    data: {
      kind: "lounge",
      guestName: fields.guestName ?? "Saba Tesfaye",
      phone: "+251922345678",
      partySize: fields.partySize ?? 4,
      startsAt: new Date(fields.startsAt),
      sectionId: fields.sectionId ?? null,
      note: fields.note ?? null,
      ...(fields.createdAt && { createdAt: fields.createdAt }),
    },
  });
}

const list = (query: string, cookie = desk.cookie) =>
  call("GET", `/api/v1/requests${query}`, cookie);
const listOk = async (query: string) => {
  const response = await list(query);
  expect(response.status).toBe(200);
  return dataOf<RequestList>(response);
};
const detail = (id: string, cookie = desk.cookie) => call("GET", `/api/v1/requests/${id}`, cookie);
const detailOk = async (id: string) => {
  const response = await detail(id);
  expect(response.status).toBe(200);
  return dataOf<RequestDetailView>(response);
};
const decline = (id: string, body: unknown, cookie = desk.cookie, key?: string) =>
  call("POST", `/api/v1/requests/${id}/decline`, cookie, body, key);

/** The open request's availability hint, as the queue shows it. */
const availabilityOf = async (id: string) => (await detailOk(id)).availability;

let types = 0;
/** A room type of its own name, taking `maxGuests`, with `rooms` ready rooms. */
async function roomType(maxGuests: number, rooms: number) {
  types += 1;
  const type = await db.roomType.create({
    data: { name: `Type ${types}`, maxGuests, nightlyRate: 240_000 },
  });
  const added = [];
  for (let n = 0; n < rooms; n += 1) added.push(await addRoom(type.id));
  return { type, rooms: added };
}

// ── 3.1 The queue and one request (D9) ───────────────────────────────────

describe("the queue (D9)", () => {
  it("Oldest first: open requests come oldest first, both kinds, with the open counts", async () => {
    // Arrived at 09:00, 10:00 and 11:00 (three, two and one hours ago).
    const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000);
    const second = await loungeRequest({
      startsAt: addisInstant(localDate(5), "20:00"),
      createdAt: hoursAgo(2),
    });
    const first = await roomRequest({
      checkIn: localDate(10),
      checkOut: localDate(12),
      createdAt: hoursAgo(3),
    });
    const third = await roomRequest({
      checkIn: localDate(20),
      checkOut: localDate(21),
      createdAt: hoursAgo(1),
    });

    const page = await listOk("");
    expect(page.requests.map((request) => request.id)).toEqual([first.id, second.id, third.id]);
    expect(page.nextCursor).toBeNull();
    expect(page.counts).toEqual({ room: 2, lounge: 1 });

    const rooms = await listOk("?kind=room");
    expect(rooms.requests.map((request) => request.id)).toEqual([first.id, third.id]);
    // The chips count every open request, whatever the kind asked for.
    expect(rooms.counts).toEqual({ room: 2, lounge: 1 });

    const [room] = page.requests;
    expect(room).toMatchObject({
      kind: "room",
      status: "open",
      guestName: "Abebe Kebede",
      phone: "+251911234567",
      partySize: 2,
      room: { checkInDate: localDate(10), checkOutDate: localDate(12), nights: 2, roomType: null },
      lounge: null,
      datePassed: false,
      decidedBy: null,
      decidedAt: null,
      version: 0,
    });
    expect(page.requests[1]).toMatchObject({
      kind: "lounge",
      room: null,
      lounge: { date: localDate(5), time: "20:00", section: null },
    });
  });

  it("Long queue: 120 open requests come in three pages, none twice and none missed, when many share one createdAt", async () => {
    const shared = new Date(Date.now() - 7_200_000);
    const rows = Array.from({ length: 120 }, (_, n) => ({
      id: newId(),
      kind: "lounge" as const,
      guestName: `Guest ${n}`,
      phone: "+251933000000",
      partySize: 2,
      startsAt: new Date(addisInstant(localDate(30), "19:00")),
      // Forty share one instant, across the first page's end.
      createdAt: n >= 30 && n < 70 ? shared : new Date(shared.getTime() + (n - 70) * 1_000),
    }));
    await db.bookingRequest.createMany({ data: rows });
    const expected = (
      await db.bookingRequest.findMany({
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true },
      })
    ).map((row) => row.id);

    const seen: string[] = [];
    const sizes: number[] = [];
    let cursor: string | null = null;
    let first: string | null = null;
    do {
      const page: RequestList = await listOk(
        cursor ? `?view=open&cursor=${encodeURIComponent(cursor)}` : "?view=open",
      );
      sizes.push(page.requests.length);
      seen.push(...page.requests.map((request) => request.id));
      first ??= page.nextCursor;
      cursor = page.nextCursor;
    } while (cursor);

    expect(sizes).toEqual([50, 50, 20]);
    expect(new Set(seen).size).toBe(120);
    expect(seen).toEqual(expected);

    // Another view's cursor, or one this list never gave, is refused (D9).
    for (const query of [
      `?view=declined&cursor=${first}`,
      `?view=confirmed&cursor=${first}`,
      "?cursor=not-a-cursor",
    ]) {
      const response = await list(query);
      expect(response.status).toBe(422);
      expect(await errorOf(response)).toMatchObject({
        code: "validation",
        details: {
          fields: [{ field: "cursor", messages: ["This link to a page is no longer valid"] }],
        },
      });
    }
  });

  it("decided views list the newest decision first, with who decided, when, the reason and the booking", async () => {
    const at = (minutes: number) => new Date(Date.now() - minutes * 60_000);
    const declined = async (guestName: string, decidedAt: Date, decidedById: string) => {
      const row = await roomRequest({ checkIn: localDate(40), checkOut: localDate(41), guestName });
      return db.bookingRequest.update({
        where: { id: row.id },
        data: { status: "declined", declineReason: "Fully booked", decidedById, decidedAt },
      });
    };
    const older = await declined("Older Decision", at(60), desk.id);
    const newest = await declined("Newest Decision", at(5), otherDesk.id);
    const middle = await declined("Middle Decision", at(30), desk.id);
    await roomRequest({ checkIn: localDate(40), checkOut: localDate(41) });

    const page = await listOk("?view=declined");
    expect(page.requests.map((request) => request.id)).toEqual([newest.id, middle.id, older.id]);
    expect(page.requests[0]).toMatchObject({
      status: "declined",
      availability: null,
      declineReason: "Fully booked",
      decidedBy: { id: otherDesk.id, name: "queue-desk-two" },
      decidedAt: newest.decidedAt!.toISOString(),
    });
    expect(page.counts).toEqual({ room: 1, lounge: 0 });

    const { type } = await roomType(2, 1);
    const booking = await addBooking(desk.id, {
      roomTypeId: type.id,
      checkInDate: "2027-01-12",
      checkOutDate: "2027-01-14",
      fullName: "Abebe Kebede",
    });
    const confirmed = await roomRequest({ checkIn: "2027-01-12", checkOut: "2027-01-14" });
    await db.bookingRequest.update({
      where: { id: confirmed.id },
      data: { status: "confirmed", bookingId: booking.id, decidedById: desk.id, decidedAt: at(1) },
    });
    const confirmedPage = await listOk("?view=confirmed");
    expect(confirmedPage.requests).toHaveLength(1);
    expect(confirmedPage.requests[0]).toMatchObject({
      status: "confirmed",
      decidedBy: { id: desk.id, name: "queue-desk" },
      booking: { id: booking.id, status: "booked", label: "Abebe Kebede, 12–14 Jan" },
      reservation: null,
    });
  });

  it("one request carries the prefill of its booking form, and of its reservation form", async () => {
    const { type } = await roomType(3, 1);
    const room = await roomRequest({
      checkIn: localDate(14),
      checkOut: localDate(17),
      guests: 3,
      roomTypeId: type.id,
      guestName: "Abebe Bekele Kebede",
      note: "Late arrival",
    });
    const roomView = await detailOk(room.id);
    expect(roomView.room?.roomType).toEqual({ id: type.id, name: type.name });
    expect(roomView.prefill).toEqual({
      kind: "room",
      booking: {
        fullName: "Abebe Bekele Kebede",
        surname: "Kebede",
        phone: "+251911234567",
        guests: 3,
        checkInDate: localDate(14),
        checkOutDate: localDate(17),
        roomTypeId: type.id,
        note: "Late arrival",
      },
    });

    const section = await addSection("Prefill Terrace", admin.cookie);
    const lounge = await loungeRequest({
      startsAt: addisInstant(localDate(6), "21:30"),
      partySize: 6,
      sectionId: section.id,
    });
    const loungeView = await detailOk(lounge.id);
    expect(loungeView.lounge?.section).toEqual({ id: section.id, name: "Prefill Terrace" });
    expect(loungeView.prefill).toEqual({
      kind: "lounge",
      reservation: {
        guestName: "Saba Tesfaye",
        phone: "+251922345678",
        partySize: 6,
        date: localDate(6),
        time: "21:30",
        minutes: 120,
        sectionId: section.id,
      },
    });

    // With no preference, no type or section is filled; a decided request has none.
    const any = await roomRequest({ checkIn: localDate(14), checkOut: localDate(15) });
    expect((await detailOk(any.id)).prefill).toEqual({
      kind: "room",
      booking: expect.not.objectContaining({ roomTypeId: expect.anything() }),
    });
    await db.bookingRequest.update({
      where: { id: any.id },
      data: {
        status: "declined",
        declineReason: "No",
        decidedById: desk.id,
        decidedAt: new Date(),
      },
    });
    expect((await detailOk(any.id)).prefill).toBeNull();
  });
});

// ── 3.2 Availability (D10) ───────────────────────────────────────────────

describe("availability in the queue (D10)", () => {
  it("No room free: a type full on one night is not available, naming the night", async () => {
    const { type, rooms } = await roomType(2, 1);
    const [checkIn, full, checkOut] = [localDate(50), localDate(51), localDate(53)];
    await addBooking(desk.id, {
      roomTypeId: type.id,
      roomId: rooms[0]!.id,
      checkInDate: full,
      checkOutDate: localDate(52),
    });
    const request = await roomRequest({ checkIn, checkOut, roomTypeId: type.id });
    expect(await availabilityOf(request.id)).toEqual({
      verdict: "not_available",
      freeCount: 0,
      fullNights: [full],
    });
    const [listed] = (await listOk("")).requests;
    expect(listed?.availability).toEqual({
      verdict: "not_available",
      freeCount: 0,
      fullNights: [full],
    });
  });

  it("a type with a room free every night is free, and an out-of-order room lowers the count", async () => {
    const { type, rooms } = await roomType(2, 3);
    const request = await roomRequest({
      checkIn: localDate(60),
      checkOut: localDate(62),
      roomTypeId: type.id,
    });
    await addBooking(desk.id, {
      roomTypeId: type.id,
      checkInDate: localDate(61),
      checkOutDate: localDate(62),
    });
    expect(await availabilityOf(request.id)).toEqual({
      verdict: "free",
      freeCount: 2,
      fullNights: [],
    });

    await db.room.update({
      where: { id: rooms[0]!.id },
      data: { status: "out_of_order", outOfOrderNote: "Leaking pipe" },
    });
    expect(await availabilityOf(request.id)).toEqual({
      verdict: "free",
      freeCount: 1,
      fullNights: [],
    });
  });

  it("with no room type, the best type that takes the party decides", async () => {
    const small = await roomType(2, 2);
    const large = await roomType(4, 1);
    const [checkIn, checkOut] = [localDate(70), localDate(72)];
    await addBooking(desk.id, {
      roomTypeId: large.type.id,
      checkInDate: checkIn,
      checkOutDate: localDate(71),
    });

    // Only the large type takes four, and it is full on the first night.
    const four = await roomRequest({ checkIn, checkOut, guests: 4 });
    expect(await availabilityOf(four.id)).toEqual({
      verdict: "not_available",
      freeCount: 0,
      fullNights: [checkIn],
    });

    // Two fit either; the small type, with two rooms free, decides.
    const two = await roomRequest({ checkIn, checkOut, guests: 2 });
    expect(await availabilityOf(two.id)).toEqual({
      verdict: "free",
      freeCount: 2,
      fullNights: [],
    });

    // A party no type takes has no room free on any night.
    const five = await roomRequest({ checkIn, checkOut, guests: 5 });
    expect(await availabilityOf(five.id)).toEqual({
      verdict: "not_available",
      freeCount: 0,
      fullNights: [checkIn, localDate(71)],
    });
    expect(small.rooms).toHaveLength(2);
  });

  it("Table free: 6 guests on the Terrace at 20:00, with a Terrace table for 6 free then", async () => {
    const section = await addSection("Terrace", admin.cookie);
    const table = await addTable(section.id, "T1", admin.cookie, 6);
    await addTable(section.id, "T2", admin.cookie, 4);
    const startsAt = addisInstant(localDate(8), "20:00");
    const request = await loungeRequest({ startsAt, partySize: 6, sectionId: section.id });
    expect(await availabilityOf(request.id)).toEqual({
      verdict: "free",
      freeCount: 1,
      fullNights: [],
    });

    // A reservation meeting [20:00, 22:00) takes the table.
    await reserve(table.id, desk.id, {
      startsAt: new Date(addisInstant(localDate(8), "21:30")),
      endsAt: new Date(addisInstant(localDate(8), "23:30")),
    });
    expect(await availabilityOf(request.id)).toEqual({
      verdict: "not_available",
      freeCount: 0,
      fullNights: [],
    });

    // One ending at the request's start does not.
    const early = await loungeRequest({
      startsAt: addisInstant(localDate(8), "23:30"),
      partySize: 6,
      sectionId: section.id,
    });
    expect((await availabilityOf(early.id))?.verdict).toBe("free");
  });

  it("a section booking takes a table of its section, and Any area counts every section", async () => {
    const booked = await addSection("Booked Deck", admin.cookie);
    await addTable(booked.id, "D1", admin.cookie, 4);
    const startsAt = addisInstant(localDate(9), "19:00");
    const inSection = await loungeRequest({ startsAt, partySize: 4, sectionId: booked.id });
    expect((await availabilityOf(inSection.id))?.freeCount).toBe(1);
    const anyBefore = (await availabilityOf((await loungeRequest({ startsAt, partySize: 4 })).id))!
      .freeCount!;

    await db.reservation.create({
      data: {
        id: newId(),
        guestName: "Section Party",
        phone: "+251911000000",
        partySize: 4,
        startsAt: new Date(addisInstant(localDate(9), "18:00")),
        endsAt: new Date(addisInstant(localDate(9), "20:00")),
        sectionId: booked.id,
        createdById: desk.id,
      },
    });
    expect(await availabilityOf(inSection.id)).toEqual({
      verdict: "not_available",
      freeCount: 0,
      fullNights: [],
    });
    const any = await loungeRequest({ startsAt, partySize: 4 });
    expect((await availabilityOf(any.id))?.freeCount).toBe(anyBefore - 1);
  });

  it("Date passed: a check-in before today, or a lounge request for yesterday evening, wins with no count", async () => {
    const { type } = await roomType(2, 1);
    const passed = await roomRequest({
      checkIn: localDate(-1),
      checkOut: localDate(1),
      roomTypeId: type.id,
    });
    const tonight = await roomRequest({
      checkIn: localDate(0),
      checkOut: localDate(1),
      roomTypeId: type.id,
    });
    const started = await loungeRequest({ startsAt: addisInstant(localDate(-1), "20:00") });
    const justStarted = await loungeRequest({ startsAt: new Date(Date.now() - 60_000) });

    const datePassed = { verdict: "date_passed", freeCount: null, fullNights: [] };
    expect(await detailOk(passed.id)).toMatchObject({ datePassed: true, availability: datePassed });
    expect(await detailOk(started.id)).toMatchObject({
      datePassed: true,
      availability: datePassed,
    });
    expect((await detailOk(justStarted.id)).availability).toEqual(datePassed);
    expect(await detailOk(tonight.id)).toMatchObject({
      datePassed: false,
      availability: { verdict: "free", freeCount: 1 },
    });
  });
});

// ── 3.3 Decline (D13, D15, D16) ──────────────────────────────────────────

describe("decline (D13)", () => {
  it("Decline without reason: a blank or overlong reason is refused on reason, and nothing changes", async () => {
    const request = await roomRequest({ checkIn: localDate(10), checkOut: localDate(11) });
    const blank = await decline(request.id, { version: 0, reason: "   " });
    expect(blank.status).toBe(422);
    expect(await errorOf(blank)).toMatchObject({
      code: "validation",
      details: { fields: [{ field: "reason", messages: ["Enter a reason for declining"] }] },
    });
    const long = await decline(request.id, { version: 0, reason: "x".repeat(201) });
    expect(long.status).toBe(422);
    expect(await errorOf(long)).toMatchObject({
      details: {
        fields: [{ field: "reason", messages: ["Keep the reason under 200 characters"] }],
      },
    });
    expect((await db.bookingRequest.findUniqueOrThrow({ where: { id: request.id } })).status).toBe(
      "open",
    );
  });

  it("Decline a request: declined with the reason, who and when, audited, signalled and its notices dismissed", async () => {
    const request = await loungeRequest({ startsAt: addisInstant(localDate(4), "20:00") });
    const other = await loungeRequest({ startsAt: addisInstant(localDate(4), "20:00") });
    const notice = (recipientId: string, entityId: string) => ({
      recipientId,
      kind: "booking_request" as const,
      title: "Table request",
      href: `/requests/${entityId}`,
      entityType: "booking-request",
      entityId,
    });
    await db.notification.createMany({
      data: [
        notice(desk.id, request.id),
        notice(otherDesk.id, request.id),
        notice(admin.id, request.id),
        notice(desk.id, other.id),
      ],
    });
    const userEvents: [RealtimeTopic, RealtimeEvent][] = [];
    const stop = realtime.memory!.subscribe(
      [`user:${desk.id}`, `user:${otherDesk.id}`, `user:${admin.id}`],
      (topic, event) => userEvents.push([topic, event]),
    );

    const response = await decline(request.id, {
      version: 0,
      reason: "  No Suite free on those dates  ",
    });
    stop();
    expect(response.status).toBe(200);
    const view = await dataOf<RequestView>(response);
    expect(view).toMatchObject({
      id: request.id,
      status: "declined",
      declineReason: "No Suite free on those dates",
      decidedBy: { id: desk.id, name: "queue-desk" },
      availability: null,
      version: 1,
    });
    expect(Date.now() - Date.parse(view.decidedAt!)).toBeLessThan(60_000);

    expect(await auditEntries("booking-request.declined", desk.id)).toEqual([
      expect.objectContaining({
        entityType: "booking-request",
        entityId: request.id,
        before: { status: "open", kind: "lounge" },
        after: { status: "declined", reason: "No Suite free on those dates" },
      }),
    ]);
    expect(heard).toEqual([["requests", { type: "request.changed", id: request.id }]]);

    // Request decided elsewhere: every recipient's notice of it is dismissed.
    const notices = await db.notification.findMany({
      where: { entityType: "booking-request" },
      select: { entityId: true, recipientId: true, dismissedAt: true },
    });
    for (const row of notices) {
      expect({ ...row, dismissed: row.dismissedAt !== null }).toMatchObject({
        dismissed: row.entityId === request.id,
      });
    }
    expect(new Set(userEvents.map(([topic]) => topic))).toEqual(
      new Set([`user:${desk.id}`, `user:${otherDesk.id}`, `user:${admin.id}`]),
    );
  });

  it("Decided request: a second decline, from anyone, is not_open with the status; a stale version is record_changed", async () => {
    const request = await roomRequest({ checkIn: localDate(10), checkOut: localDate(12) });
    const stale = await decline(request.id, { version: 3, reason: "No rooms" });
    expect(stale.status).toBe(409);
    expect((await errorOf(stale)).code).toBe("record_changed");

    expect((await decline(request.id, { version: 0, reason: "No rooms" })).status).toBe(200);
    heard.length = 0;
    const again = await decline(request.id, { version: 1, reason: "Still none" }, otherDesk.cookie);
    expect(again.status).toBe(409);
    expect(await errorOf(again)).toMatchObject({
      code: "conflict",
      message: "This request has already been decided",
      details: { reason: "not_open", status: "declined" },
    });
    expect(heard).toEqual([]);
    expect(await auditEntries("booking-request.declined", otherDesk.id)).toEqual([]);
    const row = await db.bookingRequest.findUniqueOrThrow({ where: { id: request.id } });
    expect(row).toMatchObject({ declineReason: "No rooms", decidedById: desk.id, version: 1 });

    // A request already confirmed is refused and stays confirmed.
    const { type } = await roomType(2, 1);
    const booking = await addBooking(desk.id, {
      roomTypeId: type.id,
      checkInDate: localDate(80),
      checkOutDate: localDate(81),
    });
    const confirmed = await roomRequest({ checkIn: localDate(80), checkOut: localDate(81) });
    await db.bookingRequest.update({
      where: { id: confirmed.id },
      data: {
        status: "confirmed",
        bookingId: booking.id,
        decidedById: otherDesk.id,
        decidedAt: new Date(),
        version: 1,
      },
    });
    const late = await decline(confirmed.id, {
      version: 1,
      reason: "No Suite free on those dates",
    });
    expect(late.status).toBe(409);
    expect((await errorOf(late)).details).toMatchObject({
      reason: "not_open",
      status: "confirmed",
    });
    expect(
      await db.bookingRequest.findUniqueOrThrow({ where: { id: confirmed.id } }),
    ).toMatchObject({ status: "confirmed", bookingId: booking.id, declineReason: null });
  });
});

// ── 3.4 The routes (D8, D9, D13) ─────────────────────────────────────────

/** Why the guard allows or refuses front desk `permission`. */
const reasonOf = (permission: "requests.request.view" | "requests.request.handle") =>
  guard.authorize(desk.headers, permission).then(
    () => "allowed",
    (error: { decision?: { reason?: string } }) => error.decision?.reason,
  );

describe("the routes (D8)", () => {
  it("Waiter opens the requests: 403 on the queue, one request and decline", async () => {
    const request = await roomRequest({ checkIn: localDate(10), checkOut: localDate(11) });
    for (const response of [
      await list("", waiter.cookie),
      await detail(request.id, waiter.cookie),
      await decline(request.id, { version: 0, reason: "No" }, waiter.cookie),
    ]) {
      expect(response.status).toBe(403);
      expect((await errorOf(response)).code).toBe("forbidden");
    }
  });

  it("answers 403 module-off on every route while requests is off", async () => {
    const request = await roomRequest({ checkIn: localDate(10), checkOut: localDate(11) });
    expect((await putFlag("requests", { defaultValue: false }, admin.cookie)).status).toBe(200);
    try {
      for (const response of [
        await list(""),
        await detail(request.id),
        await decline(request.id, { version: 0, reason: "No" }),
      ]) {
        expect(response.status).toBe(403);
        expect((await errorOf(response)).code).toBe("forbidden");
      }
      // The guard refuses both permissions with `module-off` (ARCH-005 §2).
      for (const permission of ["requests.request.view", "requests.request.handle"] as const) {
        expect(await reasonOf(permission)).toBe("module-off");
      }
    } finally {
      expect(
        (await putFlag("requests", { defaultValue: true, version: 0 }, admin.cookie)).status,
      ).toBe(200);
    }
    expect((await list("")).status).toBe(200);
    expect(await reasonOf("requests.request.handle")).toBe("allowed");
  });

  it("an unknown id is not_found, No such request", async () => {
    for (const response of [
      await detail(newId()),
      await decline(newId(), { version: 0, reason: "No" }),
    ]) {
      expect(response.status).toBe(404);
      expect(await errorOf(response)).toMatchObject({
        code: "not_found",
        message: "No such request",
      });
    }
  });

  it("a replayed decline with the same Idempotency-Key answers its first result and declines once", async () => {
    const request = await roomRequest({ checkIn: localDate(10), checkOut: localDate(11) });
    const key = newId();
    const body = { version: 0, reason: "We could not reach the guest" };
    const first = await decline(request.id, body, admin.cookie, key);
    const replay = await decline(request.id, body, admin.cookie, key);
    expect(first.status).toBe(200);
    expect(replay.status).toBe(200);
    expect(await dataOf<RequestView>(replay)).toEqual(await dataOf<RequestView>(first));
    expect(await auditEntries("booking-request.declined", admin.id)).toHaveLength(1);
  });
});
