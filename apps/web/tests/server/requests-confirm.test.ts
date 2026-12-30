import type {
  BookingWithContactView,
  CreateBooking,
  CreateReservation,
  RequestView,
  ReservationView,
} from "@waldo/contracts";
import { createBookingIn } from "@waldo/core/inn";
import { createReservationIn } from "@waldo/core/lounge";
import { newId } from "@waldo/shared";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { guard } from "@/server/auth";
import { contextFor } from "@/server/context";
import { db } from "@/server/db";
import { auditEntries, putFlag, signedInStaff } from "./helpers";
import { addisInstant, lettingGoTogether, localDate } from "./lounge-booking-helpers";
import { call, dataOf, errorOf, listen } from "./service-helpers";
import { addSection, addTable, openBillOn } from "./venue-helpers";

/**
 * Confirm and link (FEATURE-0804, tasks 4.1 to 4.4; booking-requests spec
 * "Confirm a room request" to "Request decided elsewhere"; EPIC-08/D8, D11,
 * D12, D14 to D16) through the mounted `/api` route against a real
 * database. The request forms are FEATURE-0802's, so the requests and their
 * notices are written straight to the database.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "confirm-admin@example.et");
const desk = await signedInStaff("front_desk", "confirm-desk@example.et");
const desk2 = await signedInStaff("front_desk", "confirm-desk2@example.et");
const waiter = await signedInStaff("waiter", "confirm-waiter@example.et");

const vip = await addSection("Confirm VIP", admin.cookie);

const heard = listen(["requests", "frontdesk", "lounge", `user:${desk.id}`, `user:${desk2.id}`]);
beforeEach(() => heard.clear());

// ── Factories ─────────────────────────────────────────────────────────────

let types = 0;
let rooms = 0;
/** A fresh room type with `count` ready rooms, so each test owns its counts. */
async function roomType(count: number, maxGuests = 2) {
  const type = await db.roomType.create({
    data: { name: `Confirm Double ${++types}`, maxGuests, nightlyRate: 360_000 },
  });
  const made = [];
  for (let i = 0; i < count; i++) {
    made.push(
      await db.room.create({ data: { number: `C${++rooms}`, floor: 3, roomTypeId: type.id } }),
    );
  }
  return { type, rooms: made };
}

let tables = 0;
const freshTable = (seats = 4) => addTable(vip.id, `CF${++tables}`, admin.cookie, seats);

/** Stays well ahead of today, so no test meets "the check-in date has passed". */
const checkIn = localDate(20);
const checkOut = localDate(22);
/** A lounge evening well ahead. */
const evening = localDate(5);

/** An open room request, as the room form saves it (FEATURE-0802). */
function roomRequest(roomTypeId: string | null = null, guestName = "Abebe Kebede") {
  return db.bookingRequest.create({
    data: {
      kind: "room",
      guestName,
      phone: "+251911234567",
      partySize: 2,
      checkInDate: new Date(`${checkIn}T00:00:00Z`),
      checkOutDate: new Date(`${checkOut}T00:00:00Z`),
      roomTypeId,
    },
  });
}

/** An open lounge request, as the lounge form saves it (FEATURE-0802). */
function loungeRequest(partySize = 2, guestName = "Saba Tesfaye") {
  return db.bookingRequest.create({
    data: {
      kind: "lounge",
      guestName,
      phone: "+251911765432",
      partySize,
      startsAt: new Date(addisInstant(evening, "20:00")),
      sectionId: vip.id,
    },
  });
}

/** The request's `booking_request` notice for each front-desk account (D15). */
async function noticesOf(requestId: string) {
  for (const recipient of [desk, desk2]) {
    await db.notification.create({
      data: {
        recipientId: recipient.id,
        kind: "booking_request",
        title: "Room request",
        href: `/requests/${requestId}`,
        entityType: "booking-request",
        entityId: requestId,
      },
    });
  }
}

const stay = (body: Partial<CreateBooking> = {}): CreateBooking =>
  ({
    fullName: "Abebe Kebede",
    surname: "Kebede",
    phone: "0911234567",
    guests: 2,
    checkInDate: checkIn,
    checkOutDate: checkOut,
    ...body,
  }) as CreateBooking;

const table = (body: Partial<CreateReservation> = {}): CreateReservation =>
  ({
    guestName: "Saba Tesfaye",
    phone: "0911765432",
    partySize: 2,
    date: evening,
    time: "20:00",
    ...body,
  }) as CreateReservation;

const confirmBooking = (id: string, body: unknown, cookie = desk.cookie, key?: string) =>
  call("POST", `/api/v1/requests/${id}/booking`, cookie, body, key);
const confirmReservation = (id: string, body: unknown, cookie = desk.cookie, key?: string) =>
  call("POST", `/api/v1/requests/${id}/reservation`, cookie, body, key);

const requestRow = (id: string) => db.bookingRequest.findUniqueOrThrow({ where: { id } });

/** Nothing about the request changed: still open, no decider, no link. */
async function expectStillOpen(id: string) {
  expect(await requestRow(id)).toMatchObject({
    status: "open",
    decidedById: null,
    decidedAt: null,
    bookingId: null,
    reservationId: null,
    version: 0,
  });
}

// ── Confirm by saving (D11) ───────────────────────────────────────────────

describe("The create bodies inside a caller's transaction (task 4.1)", () => {
  it("a refused createBookingIn or createReservationIn writes nothing and sends nothing", async () => {
    const { type } = await roomType(1, 2);
    const t = await freshTable(2);
    const actor = await guard.authorize(desk.headers, "inn.booking.manage");
    const ctx = contextFor(actor, desk.headers);
    const counts = async () => ({
      bookings: await db.booking.count(),
      guests: await db.guest.count(),
      reservations: await db.reservation.count(),
      entries: await db.auditEntry.count(),
    });
    const before = await counts();
    heard.clear();

    const [booking, reservation] = await db.$transaction(async (tx) => [
      await createBookingIn(ctx, tx, stay({ roomTypeId: type.id, guests: 3 })),
      await createReservationIn(ctx, tx, table({ tableId: t.id, partySize: 6 })),
    ]);
    expect(booking).toMatchObject({ ok: false, error: { code: "validation" } });
    expect(reservation).toMatchObject({
      ok: false,
      error: { code: "conflict", details: { reason: "over_capacity" } },
    });
    expect(await counts()).toEqual(before);
    expect(heard.heard).toEqual([]);
  });
});

describe("Confirm by saving the booking (D11)", () => {
  it("Confirm a room request: the booking is saved, the request confirmed and linked to it", async () => {
    const { type } = await roomType(2);
    const request = await roomRequest(type.id);
    await noticesOf(request.id);

    const response = await confirmBooking(request.id, {
      version: 0,
      booking: stay({ roomTypeId: type.id }),
    });
    expect(response.status).toBe(200);
    const view = await dataOf<RequestView>(response);
    const booking = await db.booking.findFirstOrThrow({ where: { roomTypeId: type.id } });
    expect(view).toMatchObject({
      id: request.id,
      status: "confirmed",
      decidedBy: { id: desk.id },
      booking: { id: booking.id, status: "booked", label: expect.stringContaining("Abebe Kebede") },
      reservation: null,
      availability: null,
      version: 1,
    });
    expect(await requestRow(request.id)).toMatchObject({
      status: "confirmed",
      bookingId: booking.id,
      decidedById: desk.id,
    });

    // The audit entry beside the booking's own (D16).
    const [entry] = await auditEntries("booking-request.confirmed", desk.id).then((all) =>
      all.filter((e) => e.entityId === request.id),
    );
    expect(entry).toMatchObject({
      entityType: "booking-request",
      before: { status: "open" },
      after: { status: "confirmed", kind: "room", bookingId: booking.id, how: "created" },
    });
    const created = await auditEntries("booking.created", desk.id);
    expect(created.some((e) => e.entityId === booking.id)).toBe(true);

    // The signals and the dismissals (D15).
    const events = heard.heard.map(([topic, event]) => [topic, event.type]);
    expect(events).toEqual(
      expect.arrayContaining([
        ["requests", "request.changed"],
        ["frontdesk", "booking.changed"],
        [`user:${desk.id}`, "notification.changed"],
        [`user:${desk2.id}`, "notification.changed"],
      ]),
    );
    const notices = await db.notification.findMany({ where: { entityId: request.id } });
    expect(notices).toHaveLength(2);
    expect(notices.every((n) => n.dismissedAt !== null)).toBe(true);
  });

  it("Confirm a lounge request: the reservation is saved and linked, its own signal sent", async () => {
    const t = await freshTable();
    const request = await loungeRequest();
    const response = await confirmReservation(request.id, {
      version: 0,
      reservation: table({ tableId: t.id }),
    });
    expect(response.status).toBe(200);
    const view = await dataOf<RequestView>(response);
    const reservation = await db.reservation.findFirstOrThrow({ where: { tableId: t.id } });
    expect(view).toMatchObject({
      status: "confirmed",
      booking: null,
      reservation: { id: reservation.id, status: "booked" },
    });
    expect(view.reservation!.label).toContain("Saba Tesfaye");
    const entries = await auditEntries("booking-request.confirmed", desk.id);
    expect(entries.find((e) => e.entityId === request.id)?.after).toMatchObject({
      kind: "lounge",
      reservationId: reservation.id,
      how: "created",
    });
    expect((await auditEntries("reservation.created", desk.id)).at(-1)?.entityId).toBe(
      reservation.id,
    );
    const events = heard.heard.map(([topic, event]) => [topic, event.type]);
    expect(events).toEqual(
      expect.arrayContaining([
        ["requests", "request.changed"],
        ["lounge", "reservation.changed"],
      ]),
    );
  });

  it("Booking refused: the inn's own answer, unchanged, and nothing written", async () => {
    const { type } = await roomType(1);
    // The only room is taken on the first night.
    const first = await call("POST", "/api/v1/inn/bookings", desk.cookie, {
      ...stay({ roomTypeId: type.id, fullName: "Other Guest", surname: "Guest" }),
      checkOutDate: localDate(21),
    });
    expect(first.status).toBe(201);
    const request = await roomRequest(type.id);
    await noticesOf(request.id);
    const guests = await db.guest.count();
    const entries = await db.auditEntry.count();
    heard.clear();

    const response = await confirmBooking(request.id, {
      version: 0,
      booking: stay({ roomTypeId: type.id }),
    });
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      code: "conflict",
      details: { reason: "no_room_free", nights: [checkIn] },
    });
    await expectStillOpen(request.id);
    expect(await db.booking.count({ where: { roomTypeId: type.id } })).toBe(1);
    expect(await db.guest.count()).toBe(guests);
    expect(await db.auditEntry.count()).toBe(entries);
    expect(heard.heard).toEqual([]);
    const notices = await db.notification.findMany({ where: { entityId: request.id } });
    expect(notices.every((n) => n.dismissedAt === null)).toBe(true);
  });

  it("passes the inn's validation through on the booking's field", async () => {
    const { type } = await roomType(1, 2);
    const request = await roomRequest(type.id);
    const response = await confirmBooking(request.id, {
      version: 0,
      booking: stay({ roomTypeId: type.id, guests: 3 }),
    });
    expect(response.status).toBe(422);
    expect(JSON.stringify(await errorOf(response))).toContain("takes at most 2 guests");
    await expectStillOpen(request.id);
  });

  it("an over_capacity warning passes through, and the resend with the confirmation confirms", async () => {
    const t = await freshTable(2);
    const request = await loungeRequest(6);
    const body = { version: 0, reservation: table({ tableId: t.id, partySize: 6 }) };
    const warned = await confirmReservation(request.id, body);
    expect(warned.status).toBe(409);
    expect(await errorOf(warned)).toMatchObject({
      details: { reason: "over_capacity", seats: 2, partySize: 6 },
    });
    await expectStillOpen(request.id);
    expect(await db.reservation.count({ where: { tableId: t.id } })).toBe(0);

    const resent = await confirmReservation(request.id, {
      ...body,
      reservation: { ...body.reservation, confirmOverCapacity: true },
    });
    expect(resent.status).toBe(200);
    expect((await dataOf<RequestView>(resent)).status).toBe("confirmed");
    expect(await db.reservation.count({ where: { tableId: t.id, overCapacityOk: true } })).toBe(1);
  });

  it("a lost race on the room answers room_booked, with the request still open", async () => {
    const {
      type,
      rooms: [room],
    } = await roomType(2);
    const request = await roomRequest(type.id);
    const guest = await db.guest.create({
      data: { fullName: "First Guest", surname: "Guest", phone: "0911000000" },
    });
    // Another booking saved in a transaction still open: the pre-check cannot
    // see it, so the insert waits on `booking_room_no_overlap` until it commits.
    let inserted!: () => void;
    let release!: () => void;
    const saved = new Promise<void>((resolve) => (inserted = resolve));
    const held = new Promise<void>((resolve) => (release = resolve));
    const other = db.$transaction(
      async (tx) => {
        const row = await tx.booking.create({
          data: {
            id: newId(),
            guestId: guest.id,
            roomTypeId: type.id,
            roomId: room!.id,
            guests: 2,
            checkInDate: new Date(`${checkIn}T00:00:00Z`),
            checkOutDate: new Date(`${checkOut}T00:00:00Z`),
            createdById: desk2.id,
          },
        });
        inserted();
        await held;
        return row;
      },
      { timeout: 20_000 },
    );
    await saved;
    const answer = confirmBooking(request.id, {
      version: 0,
      booking: stay({ roomId: room!.id }),
    });
    await new Promise((resolve) => setTimeout(resolve, 500));
    release();
    const first = await other;

    const response = await answer;
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      details: { reason: "room_booked", clash: { id: first.id, guestName: "First Guest" } },
    });
    await expectStillOpen(request.id);
    expect(await db.booking.count({ where: { roomId: room!.id } })).toBe(1);
  });

  it("two requests confirmed on one table at the same moment: one is saved, the other stays open", async () => {
    for (let round = 0; round < 3; round += 1) {
      const t = await freshTable();
      const requests = [await loungeRequest(), await loungeRequest(2, "Hana Girma")] as const;
      const body = { version: 0, reservation: table({ tableId: t.id }) };
      const { answers, pastTheCheck } = await lettingGoTogether(() => [
        confirmReservation(requests[0].id, body, desk.cookie),
        confirmReservation(requests[1].id, body, desk2.cookie),
      ]);
      expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
      expect(pastTheCheck).toBe(1);
      const lost = answers[0].status === 409 ? 0 : 1;
      const saved = await db.reservation.findFirstOrThrow({ where: { tableId: t.id } });
      expect(await errorOf(answers[lost])).toMatchObject({
        details: { reason: "overlap", clash: { id: saved.id } },
      });
      await expectStillOpen(requests[lost].id);
      expect(await requestRow(requests[1 - lost]!.id)).toMatchObject({
        status: "confirmed",
        reservationId: saved.id,
      });
    }
  });

  it("a lost race on the table answers overlap, with the request still open", async () => {
    const t = await freshTable();
    const request = await loungeRequest();
    let inserted!: () => void;
    let release!: () => void;
    const saved = new Promise<void>((resolve) => (inserted = resolve));
    const held = new Promise<void>((resolve) => (release = resolve));
    const other = db.$transaction(
      async (tx) => {
        const row = await tx.reservation.create({
          data: {
            id: newId(),
            guestName: "First",
            phone: "0911000000",
            partySize: 2,
            startsAt: new Date(addisInstant(evening, "19:00")),
            endsAt: new Date(addisInstant(evening, "21:00")),
            tableId: t.id,
            createdById: desk2.id,
          },
        });
        inserted();
        await held;
        return row;
      },
      { timeout: 20_000 },
    );
    await saved;
    const answer = confirmReservation(request.id, {
      version: 0,
      reservation: table({ tableId: t.id }),
    });
    await new Promise((resolve) => setTimeout(resolve, 500));
    release();
    const first = await other;

    const response = await answer;
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      details: { reason: "overlap", clash: { id: first.id, guestName: "First" } },
    });
    await expectStillOpen(request.id);
    expect(await db.reservation.count({ where: { tableId: t.id } })).toBe(1);
  });

  it("wrong_kind: a room request sent to /reservation, and a lounge one to /booking", async () => {
    const { type } = await roomType(1);
    const room = await roomRequest(type.id);
    const lounge = await loungeRequest();
    const t = await freshTable();
    const toReservation = await confirmReservation(room.id, {
      version: 0,
      reservation: table({ tableId: t.id }),
    });
    const toBooking = await confirmBooking(lounge.id, {
      version: 0,
      booking: stay({ roomTypeId: type.id }),
    });
    for (const response of [toReservation, toBooking]) {
      expect(response.status).toBe(409);
      expect(await errorOf(response)).toMatchObject({
        code: "conflict",
        details: { reason: "wrong_kind" },
      });
    }
    await expectStillOpen(room.id);
    await expectStillOpen(lounge.id);
    expect(await db.booking.count({ where: { roomTypeId: type.id } })).toBe(0);
    expect(await db.reservation.count({ where: { tableId: t.id } })).toBe(0);
  });

  it("record_changed for an old version, and not_found for an unknown request", async () => {
    const { type } = await roomType(1);
    const request = await roomRequest(type.id);
    const stale = await confirmBooking(request.id, {
      version: 3,
      booking: stay({ roomTypeId: type.id }),
    });
    expect(stale.status).toBe(409);
    expect((await errorOf(stale)).code).toBe("record_changed");
    await expectStillOpen(request.id);

    const unknown = await confirmBooking(newId(), {
      version: 0,
      booking: stay({ roomTypeId: type.id }),
    });
    expect(unknown.status).toBe(404);
    expect(await errorOf(unknown)).toMatchObject({ code: "not_found", message: "No such request" });
    expect(await db.booking.count({ where: { roomTypeId: type.id } })).toBe(0);
  });

  it("a replay with the same Idempotency-Key answers the first result and books once", async () => {
    const { type } = await roomType(2);
    const request = await roomRequest(type.id);
    const body = { version: 0, booking: stay({ roomTypeId: type.id }) };
    const key = newId();
    const first = await confirmBooking(request.id, body, desk.cookie, key);
    const again = await confirmBooking(request.id, body, desk.cookie, key);
    expect(first.status).toBe(200);
    expect(again.status).toBe(200);
    expect(await dataOf<RequestView>(again)).toEqual(await dataOf<RequestView>(first));
    expect(await db.booking.count({ where: { roomTypeId: type.id } })).toBe(1);
  });
});

// ── Confirm by linking (D12) ──────────────────────────────────────────────

describe("Confirm by linking a booking made by hand (D12)", () => {
  async function bookedByHand(roomTypeId: string): Promise<BookingWithContactView> {
    const response = await call("POST", "/api/v1/inn/bookings", desk.cookie, stay({ roomTypeId }));
    expect(response.status).toBe(201);
    return dataOf<BookingWithContactView>(response);
  }
  async function reservedByHand(tableId: string): Promise<ReservationView> {
    const response = await call("POST", "/api/v1/reservations", desk.cookie, table({ tableId }));
    expect(response.status).toBe(201);
    return dataOf<ReservationView>(response);
  }

  it("Link a booking made by hand: confirmed with it, and nothing written on the booking", async () => {
    const { type } = await roomType(1);
    const booking = await bookedByHand(type.id);
    const before = await db.booking.findUniqueOrThrow({ where: { id: booking.id } });
    const request = await roomRequest(type.id, "Someone Else");
    await noticesOf(request.id);
    heard.clear();

    const response = await confirmBooking(request.id, { version: 0, bookingId: booking.id });
    expect(response.status).toBe(200);
    expect(await dataOf<RequestView>(response)).toMatchObject({
      status: "confirmed",
      booking: { id: booking.id, status: "booked" },
    });
    expect(await db.booking.findUniqueOrThrow({ where: { id: booking.id } })).toEqual(before);
    const entries = await auditEntries("booking-request.confirmed", desk.id);
    expect(entries.find((e) => e.entityId === request.id)?.after).toMatchObject({
      bookingId: booking.id,
      how: "linked",
    });
    const events = heard.heard.map(([topic, event]) => [topic, event.type]);
    expect(events).toContainEqual(["requests", "request.changed"]);
    expect(events).not.toContainEqual(["frontdesk", "booking.changed"]);
    const notices = await db.notification.findMany({ where: { entityId: request.id } });
    expect(notices.every((n) => n.dismissedAt !== null)).toBe(true);
  });

  it("links a reservation made by hand", async () => {
    const t = await freshTable();
    const reservation = await reservedByHand(t.id);
    const request = await loungeRequest();
    const response = await confirmReservation(request.id, {
      version: 0,
      reservationId: reservation.id,
    });
    expect(response.status).toBe(200);
    expect(await dataOf<RequestView>(response)).toMatchObject({
      status: "confirmed",
      reservation: { id: reservation.id, status: "booked" },
    });
  });

  it("Booking already linked: already_linked with the other request's id", async () => {
    const { type } = await roomType(1);
    const booking = await bookedByHand(type.id);
    const first = await roomRequest(type.id);
    const second = await roomRequest(type.id);
    expect((await confirmBooking(first.id, { version: 0, bookingId: booking.id })).status).toBe(
      200,
    );
    const response = await confirmBooking(second.id, { version: 0, bookingId: booking.id });
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      code: "conflict",
      details: { reason: "already_linked", requestId: first.id },
    });
    await expectStillOpen(second.id);
  });

  it("not_live for a cancelled booking and a completed reservation", async () => {
    const { type } = await roomType(1);
    const booking = await bookedByHand(type.id);
    const cancelled = await call(
      "POST",
      `/api/v1/inn/bookings/${booking.id}/cancel`,
      desk.cookie,
      {},
    );
    expect(cancelled.status).toBe(200);
    const room = await roomRequest(type.id);
    const refusedRoom = await confirmBooking(room.id, { version: 0, bookingId: booking.id });
    expect(refusedRoom.status).toBe(409);
    expect(await errorOf(refusedRoom)).toMatchObject({
      message: "The booking has ended",
      details: { reason: "not_live" },
    });
    await expectStillOpen(room.id);

    const t = await freshTable();
    const reservation = await reservedByHand(t.id);
    // Seated and ended with its bill (EPIC-05/D15), written straight to the database.
    const bill = await openBillOn(t.id, desk.id);
    await db.reservation.update({
      where: { id: reservation.id },
      data: {
        status: "completed",
        tableId: t.id,
        billId: bill.id,
        seatedAt: new Date(),
        seatedById: desk.id,
        endedAt: new Date(),
      },
    });
    const lounge = await loungeRequest();
    const refusedLounge = await confirmReservation(lounge.id, {
      version: 0,
      reservationId: reservation.id,
    });
    expect(refusedLounge.status).toBe(409);
    expect(await errorOf(refusedLounge)).toMatchObject({
      message: "The reservation has ended",
      details: { reason: "not_live" },
    });
    await expectStillOpen(lounge.id);
  });

  it("validation on an unknown id: on bookingId or reservationId", async () => {
    const room = await roomRequest();
    const lounge = await loungeRequest();
    const noBooking = await confirmBooking(room.id, { version: 0, bookingId: newId() });
    const noReservation = await confirmReservation(lounge.id, {
      version: 0,
      reservationId: newId(),
    });
    expect(noBooking.status).toBe(422);
    expect(await errorOf(noBooking)).toMatchObject({
      code: "validation",
      details: { fields: [{ field: "bookingId", messages: ["No such booking"] }] },
    });
    expect(noReservation.status).toBe(422);
    expect(await errorOf(noReservation)).toMatchObject({
      code: "validation",
      details: { fields: [{ field: "reservationId", messages: ["No such reservation"] }] },
    });
    await expectStillOpen(room.id);
    await expectStillOpen(lounge.id);
  });
});

// ── The routes (D8, D14, D15) ─────────────────────────────────────────────

describe("The routes (D8, D14, D15)", () => {
  it("Two staff confirm at once: one booking, one confirmation, the other told not_open", async () => {
    const { type } = await roomType(3);
    const request = await roomRequest(type.id);
    const body = { version: 0, booking: stay({ roomTypeId: type.id }) };
    const answers = await Promise.all([
      confirmBooking(request.id, body, desk.cookie),
      confirmBooking(request.id, body, desk2.cookie),
    ]);
    expect(answers.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
    const refused = answers.find((r) => r.status === 409)!;
    expect(await errorOf(refused)).toMatchObject({
      code: "conflict",
      details: { reason: "not_open", status: "confirmed" },
    });
    expect(await db.booking.count({ where: { roomTypeId: type.id } })).toBe(1);
    const row = await requestRow(request.id);
    expect(row).toMatchObject({ status: "confirmed", version: 1 });
    expect(
      await db.auditEntry.count({
        where: { action: "booking-request.confirmed", entityId: request.id },
      }),
    ).toBe(1);
  });

  it("Request decided elsewhere: confirming a declined request is not_open with its status", async () => {
    const { type } = await roomType(1);
    const request = await roomRequest(type.id);
    await db.bookingRequest.update({
      where: { id: request.id },
      data: {
        status: "declined",
        declineReason: "No room free on those dates",
        decidedById: desk2.id,
        decidedAt: new Date(),
        version: 1,
      },
    });
    const response = await confirmBooking(request.id, {
      version: 1,
      booking: stay({ roomTypeId: type.id }),
    });
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      details: { reason: "not_open", status: "declined" },
    });
    expect(await db.booking.count({ where: { roomTypeId: type.id } })).toBe(0);
  });

  it("a waiter is refused before the body is read", async () => {
    const request = await roomRequest();
    for (const response of [
      await confirmBooking(request.id, {}, waiter.cookie),
      await confirmReservation(request.id, {}, waiter.cookie),
    ]) {
      expect(response.status).toBe(403);
      expect((await errorOf(response)).code).toBe("forbidden");
    }
  });

  it("Confirm without the inn: /booking is refused with module-off, /reservation still answers", async () => {
    const { type } = await roomType(1);
    const room = await roomRequest(type.id);
    const lounge = await loungeRequest();
    const t = await freshTable();
    expect((await putFlag("inn", { defaultValue: false }, admin.cookie)).status).toBe(200);
    try {
      const refused = await confirmBooking(room.id, {
        version: 0,
        booking: stay({ roomTypeId: type.id }),
      });
      expect(refused.status).toBe(403);
      expect((await errorOf(refused)).code).toBe("forbidden");
      const reason = await guard.authorize(desk.headers, "inn.booking.manage").then(
        () => "allowed",
        (error: { decision?: { reason?: string } }) => error.decision?.reason,
      );
      expect(reason).toBe("module-off");
      // A bad body is refused the same way: the permissions come first.
      expect((await confirmBooking(room.id, {})).status).toBe(403);
      await expectStillOpen(room.id);

      const confirmed = await confirmReservation(lounge.id, {
        version: 0,
        reservation: table({ tableId: t.id }),
      });
      expect(confirmed.status).toBe(200);
    } finally {
      const flag = await db.featureFlag.findUniqueOrThrow({ where: { key: "inn" } });
      expect(
        (await putFlag("inn", { defaultValue: true, version: flag.version }, admin.cookie)).status,
      ).toBe(200);
    }
  });
});
