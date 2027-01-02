import type {
  LoungeSettingsView,
  RealtimeEvent,
  RealtimeTopic,
  ReservationView,
} from "@waldo/contracts";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { realtime } from "@/server/realtime";
import { auditEntries, signedInStaff } from "./helpers";
import {
  addisInstant,
  book,
  booked,
  change,
  changeOf,
  lettingGoTogether,
  localDate,
  localOf,
} from "./lounge-booking-helpers";
import { call, dataOf, errorOf } from "./service-helpers";
import { addSection, addTable, reserve } from "./venue-helpers";

/**
 * Booking and changing reservations (FEATURE-0502; lounge-reservations spec,
 * "Create a reservation" to "Change a reservation"; EPIC-05/D3 to D7, D13,
 * D14) through the mounted `/api` route, against a real database.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "lounge-admin@example.et");
const desk = await signedInStaff("front_desk", "lounge-desk@example.et");
const waiter = await signedInStaff("waiter", "lounge-waiter@example.et");

const vip = await addSection("VIP", admin.cookie);
const lounge = await addSection("Lounge", admin.cookie);
const v1 = await addTable(vip.id, "V1", admin.cookie, 8);
await addTable(lounge.id, "L1", admin.cookie);

const heard: [RealtimeTopic, RealtimeEvent][] = [];
realtime.memory!.subscribe(["lounge", "floor"], (topic, event) => heard.push([topic, event]));
beforeEach(() => {
  heard.length = 0;
});

/** A day well ahead, so no test meets "more than 30 minutes ago". */
const friday = localDate(3);
const saturday = localDate(4);
let tables = 0;
const phoneOf = async (id: string) =>
  (await db.reservation.findUniqueOrThrow({ where: { id } })).phone;
/** A fresh table in VIP, so each test owns its windows. */
const freshTable = (seats = 4) => addTable(vip.id, `X${++tables}`, admin.cookie, seats);

describe("Create a reservation", () => {
  it("Book a VIP table: saved as booked from Friday 21:00 to Saturday 00:00", async () => {
    const response = await book(
      {
        tableId: v1.id,
        guestName: "Saba",
        partySize: 6,
        date: friday,
        time: "21:00",
        minutes: 180,
      },
      desk.cookie,
    );
    expect(response.status).toBe(201);
    const saba = await dataOf<ReservationView>(response);
    expect(saba).toMatchObject({
      guestName: "Saba",
      phone: "0911234567",
      partySize: 6,
      status: "booked",
      place: "table",
      minutes: 180,
      startsAt: addisInstant(friday, "21:00"),
      endsAt: addisInstant(saturday, "00:00"),
      table: { id: v1.id, label: "V1", seats: 8 },
      section: { id: vip.id, name: "VIP" },
      overCapacityOk: false,
      version: 0,
    });

    const [entry] = await auditEntries("reservation.created", desk.id);
    expect(entry).toMatchObject({
      entityType: "reservation",
      entityId: saba.id,
      before: null,
      after: {
        guestName: "Saba",
        phone: "0911234567",
        table: "V1",
        overCapacityOk: false,
        sectionFullConfirmed: false,
      },
    });
    expect(heard).toContainEqual(["lounge", { type: "reservation.changed", id: saba.id }]);
    expect(heard).toContainEqual(["floor", { type: "reservation.changed", id: saba.id }]);
  });

  it("Book a section: a waiter books any table in the Lounge, saved as booked with no table", async () => {
    const rahel = await booked(
      {
        sectionId: lounge.id,
        guestName: "Rahel",
        partySize: 4,
        date: localDate(1),
        time: "19:00",
      },
      waiter.cookie,
    );
    expect(rahel).toMatchObject({
      status: "booked",
      place: "section",
      table: null,
      section: { id: lounge.id, name: "Lounge" },
    });
    // Waiters do not see the guest's phone (D11).
    expect(rahel).not.toHaveProperty("phone");
  });

  it("Missing details: a blank name, or both a table and a section, are refused with the field named", async () => {
    const day = { date: friday, time: "12:00" };
    const blank = await book({ tableId: v1.id, guestName: "  ", ...day }, desk.cookie);
    expect(blank.status).toBe(422);
    expect(JSON.stringify(await errorOf(blank))).toContain("guestName");

    const both = await book({ tableId: v1.id, sectionId: vip.id, ...day }, desk.cookie);
    expect(both.status).toBe(422);
    expect(JSON.stringify(await errorOf(both))).toContain("Choose a table or a section, not both");

    const neither = await book(day, desk.cookie);
    expect(neither.status).toBe(422);
    expect(JSON.stringify(await errorOf(neither))).toContain("tableId");

    const phone = await book({ tableId: v1.id, phone: "12345", ...day }, desk.cookie);
    expect(phone.status).toBe(422);
    expect(JSON.stringify(await errorOf(phone))).toContain("phone");
  });

  it("refuses a removed or unknown table or section", async () => {
    const gone = await freshTable();
    await db.diningTable.update({
      where: { id: gone.id },
      data: { removedAt: new Date() },
    });
    const day = { date: friday, time: "12:00" };

    const removed = await book({ tableId: gone.id, ...day }, desk.cookie);
    expect(removed.status).toBe(422);
    expect(await errorOf(removed)).toMatchObject({
      code: "validation",
      details: { fields: [{ field: "tableId", messages: ["No such table"] }] },
    });
    const unknown = await book({ sectionId: crypto.randomUUID(), ...day }, desk.cookie);
    expect(await errorOf(unknown)).toMatchObject({
      details: {
        fields: [{ field: "sectionId", messages: ["No such section"] }],
      },
    });
  });

  it("Start in the past: a start more than 30 minutes ago is refused, 20 minutes ago is not", async () => {
    const table = await freshTable();
    const hourAgo = localOf(new Date(Date.now() - 60 * 60_000));
    const response = await book({ tableId: table.id, ...hourAgo }, desk.cookie);
    expect(response.status).toBe(422);
    expect(await errorOf(response)).toMatchObject({
      details: {
        fields: [
          {
            field: "time",
            messages: ["The start is more than 30 minutes ago"],
          },
        ],
      },
    });

    const justNow = localOf(new Date(Date.now() - 20 * 60_000));
    expect((await book({ tableId: table.id, ...justNow }, desk.cookie)).status).toBe(201);
  });

  it("Not allowed: a cashier or a kitchen account is refused", async () => {
    const cashier = await signedInStaff("cashier", "lounge-cashier@example.et");
    const kitchen = await signedInStaff("kitchen", "lounge-kitchen@example.et");
    for (const { cookie } of [cashier, kitchen]) {
      const response = await book({ tableId: v1.id, date: friday, time: "09:00" }, cookie);
      expect(response.status).toBe(403);
    }
    expect(
      await db.reservation.count({
        where: { startsAt: addisInstant(friday, "09:00") },
      }),
    ).toBe(0);
  });

  it("No length given: L2 at 20:00 runs from 20:00 to 22:00", async () => {
    const l2 = await addTable(lounge.id, "L2", admin.cookie);
    const reservation = await booked({ tableId: l2.id, date: friday, time: "20:00" }, desk.cookie);
    expect(reservation).toMatchObject({
      minutes: 120,
      startsAt: addisInstant(friday, "20:00"),
      endsAt: addisInstant(friday, "22:00"),
    });
  });

  it("replays the first answer for a repeated Idempotency-Key and saves one reservation", async () => {
    const table = await freshTable();
    const body = {
      tableId: table.id,
      guestName: "Retry",
      date: friday,
      time: "13:00",
    };
    const first = await book(body, desk.cookie, "book-retry-1");
    const again = await book(body, desk.cookie, "book-retry-1");
    expect(first.status).toBe(201);
    expect(again.status).toBe(201);
    expect((await dataOf<ReservationView>(again)).id).toBe(
      (await dataOf<ReservationView>(first)).id,
    );
    expect(await db.reservation.count({ where: { tableId: table.id } })).toBe(1);
  });
});

describe("Overlap check", () => {
  it("Overlapping booking: V1 Friday 23:00 is refused with the clash shown", async () => {
    const response = await book({ tableId: v1.id, date: friday, time: "23:00" }, desk.cookie);
    expect(response.status).toBe(409);
    const saba = await db.reservation.findFirstOrThrow({
      where: { tableId: v1.id, guestName: "Saba" },
    });
    expect(await errorOf(response)).toEqual({
      code: "conflict",
      message: "V1 is booked for Saba from 21:00 to 00:00. Choose another table or time.",
      details: {
        reason: "overlap",
        clash: {
          id: saba.id,
          guestName: "Saba",
          startsAt: addisInstant(friday, "21:00"),
          endsAt: addisInstant(saturday, "00:00"),
        },
      },
    });
  });

  it("Back to back: V1 booked 19:00 to 21:00 does not block V1 from 21:00", async () => {
    const table = await freshTable();
    await booked({ tableId: table.id, date: friday, time: "19:00" }, desk.cookie);
    const next = await book({ tableId: table.id, date: friday, time: "21:00" }, desk.cookie);
    expect(next.status).toBe(201);
  });

  it("Two staff at once: one booking is saved and the others are refused with the clash", async () => {
    const table = await freshTable();
    const answers = await Promise.all(
      [desk, waiter, admin, desk].map(({ cookie }, i) =>
        book(
          {
            tableId: table.id,
            guestName: `Guest ${i}`,
            date: friday,
            time: `20:${i}0`,
          },
          cookie,
        ),
      ),
    );
    const saved = answers.filter((answer) => answer.status === 201);
    expect(saved).toHaveLength(1);
    const winner = await dataOf<ReservationView>(saved[0]!);
    for (const answer of answers.filter((a) => a.status !== 201)) {
      expect(answer.status).toBe(409);
      expect(await errorOf(answer)).toMatchObject({
        details: {
          reason: "overlap",
          clash: { id: winner.id, guestName: winner.guestName },
        },
      });
    }
    expect(await db.reservation.count({ where: { tableId: table.id } })).toBe(1);
  });

  it("Two staff at the same moment queue on the table: never a deadlock", async () => {
    for (let round = 0; round < 5; round += 1) {
      const table = await freshTable();
      const { answers, pastTheCheck } = await lettingGoTogether(() => [
        book({ tableId: table.id, date: friday, time: "20:00" }, desk.cookie),
        book({ tableId: table.id, date: friday, time: "21:00" }, waiter.cookie),
      ]);
      expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409]);
      expect(pastTheCheck).toBe(1);
      const [saved, refused] = answers[0].status === 201 ? answers : [answers[1], answers[0]];
      const winner = await dataOf<ReservationView>(saved!);
      expect(await errorOf(refused!)).toMatchObject({
        details: { reason: "overlap", clash: { id: winner.id, guestName: winner.guestName } },
      });
      expect(await db.reservation.count({ where: { tableId: table.id } })).toBe(1);
    }
  });

  it("two reservations moved to one table at the same moment: one moves, the other is refused", async () => {
    for (let round = 0; round < 5; round += 1) {
      const target = await freshTable();
      const slot = { date: friday, time: "20:00" };
      const abel = await booked({ tableId: (await freshTable()).id, ...slot }, admin.cookie);
      const hana = await booked({ tableId: (await freshTable()).id, ...slot }, admin.cookie);
      const { answers, pastTheCheck } = await lettingGoTogether(() => [
        change(abel.id, changeOf(abel, { tableId: target.id }), admin.cookie),
        change(hana.id, changeOf(hana, { tableId: target.id }), admin.cookie),
      ]);
      expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
      expect(pastTheCheck).toBe(1);
      const [moved, refused] = answers[0].status === 200 ? answers : [answers[1], answers[0]];
      const winner = await dataOf<ReservationView>(moved!);
      expect(await errorOf(refused!)).toMatchObject({
        details: { reason: "overlap", clash: { id: winner.id } },
      });
      expect(await db.reservation.count({ where: { tableId: target.id } })).toBe(1);
    }
  });

  it("maps the database's exclusion violation (23P01) to the same overlap answer", async () => {
    const table = await freshTable();
    // Another booking saved in a transaction still open: the pre-check cannot
    // see it, so the insert waits on `reservation_no_overlap` until it commits.
    let inserted!: () => void;
    let release!: () => void;
    const saved = new Promise<void>((resolve) => (inserted = resolve));
    const held = new Promise<void>((resolve) => (release = resolve));
    const other = db.$transaction(
      async (tx) => {
        const row = await tx.reservation.create({
          data: {
            id: crypto.randomUUID(),
            guestName: "First",
            phone: "0911000000",
            partySize: 2,
            startsAt: new Date(addisInstant(friday, "20:00")),
            endsAt: new Date(addisInstant(friday, "22:00")),
            tableId: table.id,
            createdById: desk.id,
          },
        });
        inserted();
        await held;
        return row;
      },
      { timeout: 20_000 },
    );
    await saved;
    const answer = book({ tableId: table.id, date: friday, time: "21:00" }, waiter.cookie);
    await new Promise((resolve) => setTimeout(resolve, 500));
    release();
    const first = await other;

    const response = await answer;
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      message: `${table.label} is booked for First from 20:00 to 22:00. Choose another table or time.`,
      details: {
        reason: "overlap",
        clash: { id: first.id, guestName: "First" },
      },
    });
    expect(await db.reservation.count({ where: { tableId: table.id } })).toBe(1);
  });

  it("Ended reservations free the table: a cancelled 21:00 booking does not block a new one", async () => {
    const table = await freshTable();
    const first = await booked({ tableId: table.id, date: friday, time: "21:00" }, desk.cookie);
    await db.reservation.update({
      where: { id: first.id },
      data: { status: "cancelled", endedAt: new Date() },
    });
    const again = await book({ tableId: table.id, date: friday, time: "21:00" }, desk.cookie);
    expect(again.status).toBe(201);
  });

  it("does not hold a section booking against the section's tables", async () => {
    const l5 = await addTable(lounge.id, "L5", admin.cookie);
    await booked({ sectionId: lounge.id, date: saturday, time: "21:00" }, desk.cookie);
    expect(
      (await book({ tableId: l5.id, date: saturday, time: "21:00" }, desk.cookie)).status,
    ).toBe(201);
  });
});

describe("Capacity check", () => {
  it("Too many guests: a 4-seat table for 6 asks to confirm and saves nothing", async () => {
    const table = await freshTable(4);
    const response = await book(
      { tableId: table.id, partySize: 6, date: friday, time: "18:00" },
      desk.cookie,
    );
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toEqual({
      code: "conflict",
      message: `${table.label} seats 4. Book it for 6 anyway?`,
      details: { reason: "over_capacity", seats: 4, partySize: 6 },
    });
    expect(await db.reservation.count({ where: { tableId: table.id } })).toBe(0);
  });

  it("Confirmed over capacity: saved, marked and audited", async () => {
    const table = await freshTable(4);
    const reservation = await booked(
      {
        tableId: table.id,
        partySize: 6,
        date: friday,
        time: "18:00",
        confirmOverCapacity: true,
      },
      desk.cookie,
    );
    expect(reservation.overCapacityOk).toBe(true);
    const entries = await auditEntries("reservation.created", desk.id);
    expect(entries.find((entry) => entry.entityId === reservation.id)).toMatchObject({
      after: { overCapacityOk: true },
    });
  });

  it("marks nothing when the confirmation was sent but the party fits", async () => {
    const table = await freshTable(4);
    const reservation = await booked(
      {
        tableId: table.id,
        partySize: 4,
        date: friday,
        time: "18:00",
        confirmOverCapacity: true,
      },
      desk.cookie,
    );
    expect(reservation.overCapacityOk).toBe(false);
  });
});

describe("Section-full warning", () => {
  it("Lounge looks full: 6 tables booked at 20:00, any Lounge table at 20:30 asks to confirm", async () => {
    const garden = await addSection("Garden", admin.cookie);
    const date = localDate(5);
    for (let i = 1; i <= 6; i++) {
      const table = await addTable(garden.id, `G${i}`, admin.cookie);
      await booked({ tableId: table.id, date, time: "20:00" }, desk.cookie);
    }
    const body = {
      sectionId: garden.id,
      guestName: "Late group",
      date,
      time: "20:30",
    };

    const warned = await book(body, desk.cookie);
    expect(warned.status).toBe(409);
    expect(await errorOf(warned)).toMatchObject({
      code: "conflict",
      details: { reason: "section_full", count: 6, tables: 6 },
    });

    const confirmed = await booked({ ...body, confirmSectionFull: true }, desk.cookie);
    const entries = await auditEntries("reservation.created", desk.id);
    expect(entries.find((entry) => entry.entityId === confirmed.id)).toMatchObject({
      after: { sectionFullConfirmed: true, section: "Garden" },
    });

    // At 23:00 the six table bookings have ended: no warning.
    expect((await book({ ...body, time: "23:00" }, desk.cookie)).status).toBe(201);
  });
});

describe("Change a reservation", () => {
  it("changes a booked reservation with its version, audited before and after, and signalled", async () => {
    const table = await freshTable(6);
    const hana = await booked(
      { tableId: table.id, guestName: "Hana", date: friday, time: "12:00" },
      desk.cookie,
    );
    heard.length = 0;

    const response = await change(
      hana.id,
      changeOf(hana, {
        guestName: "Hana Bekele",
        partySize: 5,
        time: "13:00",
        minutes: 90,
      }),
      desk.cookie,
    );
    expect(response.status).toBe(200);
    expect(await dataOf<ReservationView>(response)).toMatchObject({
      guestName: "Hana Bekele",
      partySize: 5,
      startsAt: addisInstant(friday, "13:00"),
      endsAt: addisInstant(friday, "14:30"),
      version: 1,
    });
    const [entry] = await auditEntries("reservation.changed", desk.id);
    expect(entry).toMatchObject({
      entityId: hana.id,
      before: { guestName: "Hana", partySize: 2 },
      after: {
        guestName: "Hana Bekele",
        partySize: 5,
        endsAt: addisInstant(friday, "14:30"),
      },
    });
    expect(heard).toContainEqual(["lounge", { type: "reservation.changed", id: hana.id }]);
    expect(heard).toContainEqual(["floor", { type: "reservation.changed", id: hana.id }]);
  });

  it("Move to a clashing time: refused with the clash shown, and nothing changes", async () => {
    const table = await freshTable();
    const early = await booked(
      { tableId: table.id, guestName: "Early", date: friday, time: "17:00" },
      desk.cookie,
    );
    const saba = await booked(
      { tableId: table.id, guestName: "Saba", date: friday, time: "21:00" },
      desk.cookie,
    );
    const response = await change(saba.id, changeOf(saba, { time: "18:00" }), desk.cookie);
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      details: {
        reason: "overlap",
        clash: { id: early.id, guestName: "Early" },
      },
    });
    expect(await db.reservation.findUnique({ where: { id: saba.id } })).toMatchObject({
      version: 0,
      startsAt: new Date(addisInstant(friday, "21:00")),
    });

    // Moving within its own window does not clash with itself.
    const later = await change(saba.id, changeOf(saba, { time: "21:30" }), desk.cookie);
    expect(later.status).toBe(200);
  });

  it("moves a booking from a table to a section and back, running the checks again", async () => {
    const small = await freshTable(2);
    const reservation = await booked(
      { tableId: small.id, partySize: 2, date: friday, time: "15:00" },
      desk.cookie,
    );
    const toSection = await change(
      reservation.id,
      changeOf(reservation, {
        tableId: undefined,
        sectionId: lounge.id,
        partySize: 5,
      }),
      desk.cookie,
    );
    expect(toSection.status).toBe(200);
    const moved = await dataOf<ReservationView>(toSection);
    expect(moved).toMatchObject({
      place: "section",
      table: null,
      partySize: 5,
    });

    const back = await change(
      moved.id,
      changeOf(moved, { sectionId: undefined, tableId: small.id }),
      desk.cookie,
    );
    expect(back.status).toBe(409);
    expect((await errorOf(back)).details).toMatchObject({
      reason: "over_capacity",
      seats: 2,
    });
  });

  it("does not ask again for a confirmed party, and a party that fits clears the mark", async () => {
    const table = await freshTable(4);
    const big = await booked(
      {
        tableId: table.id,
        partySize: 6,
        date: friday,
        time: "16:00",
        confirmOverCapacity: true,
      },
      desk.cookie,
    );
    const phone = await change(big.id, changeOf(big, {}, "+447700900123"), desk.cookie);
    expect(phone.status).toBe(200);
    const kept = await dataOf<ReservationView>(phone);
    expect(kept).toMatchObject({
      overCapacityOk: true,
      phone: "+447700900123",
    });

    const larger = await change(big.id, changeOf(kept, { partySize: 7 }), desk.cookie);
    expect(larger.status).toBe(409);

    const smaller = await change(big.id, changeOf(kept, { partySize: 3 }), desk.cookie);
    expect(await dataOf<ReservationView>(smaller)).toMatchObject({
      overCapacityOk: false,
    });
  });

  it("refuses moving the start more than 30 minutes into the past", async () => {
    const table = await freshTable();
    const reservation = await booked(
      { tableId: table.id, date: friday, time: "10:00" },
      desk.cookie,
    );
    const response = await change(
      reservation.id,
      changeOf(reservation, localOf(new Date(Date.now() - 2 * 60 * 60_000))),
      desk.cookie,
    );
    expect(response.status).toBe(422);
  });

  it("Change after seating: a seated reservation is refused", async () => {
    const table = await freshTable();
    const seated = await reserve(table.id, admin.id, {
      startsAt: new Date(Date.now() - 30 * 60_000),
      endsAt: new Date(Date.now() + 90 * 60_000),
      status: "seated",
    });
    const { date, time } = localOf(seated.startsAt);
    const response = await change(
      seated.id,
      {
        guestName: "Hana",
        phone: "0911000000",
        partySize: 3,
        date,
        time,
        minutes: 120,
        tableId: table.id,
        version: seated.version,
      },
      desk.cookie,
    );
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      code: "conflict",
      details: { reason: "not_booked" },
    });
  });

  it("Changed by someone else: the second change is told the record changed", async () => {
    const table = await freshTable();
    const reservation = await booked(
      { tableId: table.id, date: friday, time: "11:00" },
      desk.cookie,
    );
    const first = await change(
      reservation.id,
      changeOf(reservation, { note: "Window seat" }),
      desk.cookie,
    );
    expect(first.status).toBe(200);
    const second = await change(
      reservation.id,
      changeOf(reservation, { partySize: 3 }),
      waiter.cookie,
    );
    expect(second.status).toBe(409);
    expect((await errorOf(second)).code).toBe("record_changed");
  });

  it("keeps the saved phone when a change leaves it out, and hides it from a waiter", async () => {
    const table = await freshTable();
    const saved = await booked(
      { tableId: table.id, phone: "0911000111", date: friday, time: "15:00" },
      desk.cookie,
    );
    const { phone: _, ...body } = changeOf(saved, { note: "Window seat" });

    const byWaiter = await change(saved.id, body, waiter.cookie);
    expect(byWaiter.status).toBe(200);
    const answer = await dataOf<ReservationView>(byWaiter);
    expect(answer).toMatchObject({ note: "Window seat", version: 1 });
    expect(answer).not.toHaveProperty("phone");
    expect(await phoneOf(saved.id)).toBe("0911000111");
    const entry = (await auditEntries("reservation.changed", waiter.id)).at(-1);
    expect(entry).toMatchObject({
      entityId: saved.id,
      before: { phone: "0911000111" },
      after: { phone: "0911000111", note: "Window seat" },
    });

    // Front desk may leave it out too, and is shown the one that stayed.
    const byDesk = await change(saved.id, { ...body, partySize: 3, version: 1 }, desk.cookie);
    expect(byDesk.status).toBe(200);
    expect(await dataOf<ReservationView>(byDesk)).toMatchObject({
      phone: "0911000111",
      partySize: 3,
    });
  });

  it("saves a phone that is sent, also by a waiter, who is still not shown it", async () => {
    const table = await freshTable();
    const saved = await booked(
      { tableId: table.id, phone: "0911000111", date: friday, time: "15:00" },
      desk.cookie,
    );
    const response = await change(saved.id, changeOf(saved, {}, "0922 000 222"), waiter.cookie);
    expect(response.status).toBe(200);
    expect(await dataOf<ReservationView>(response)).not.toHaveProperty("phone");
    expect(await phoneOf(saved.id)).toBe("0922000222");
    const entry = (await auditEntries("reservation.changed", waiter.id)).at(-1);
    expect(entry).toMatchObject({
      entityId: saved.id,
      before: { phone: "0911000111" },
      after: { phone: "0922000222" },
    });
  });

  it("refuses an empty phone in a change, and a booking without one", async () => {
    const table = await freshTable();
    const place = { tableId: table.id, date: friday, time: "15:00" };
    const saved = await booked({ ...place, phone: "0911000111" }, desk.cookie);
    const empty = await change(saved.id, changeOf(saved, {}, ""), waiter.cookie);
    expect(empty.status).toBe(422);
    expect((await errorOf(empty)).details?.fields).toMatchObject([{ field: "phone" }]);
    expect(await phoneOf(saved.id)).toBe("0911000111");

    const created = await book({ ...place, time: "20:00", phone: undefined }, waiter.cookie);
    expect(created.status).toBe(422);
    expect((await errorOf(created)).details?.fields).toMatchObject([{ field: "phone" }]);
  });

  it("answers not_found for an unknown reservation and 403 without lounge.reservation.book", async () => {
    const table = await freshTable();
    const reservation = await booked(
      { tableId: table.id, date: friday, time: "08:00" },
      desk.cookie,
    );
    const unknown = await change(crypto.randomUUID(), changeOf(reservation, {}), desk.cookie);
    expect(unknown.status).toBe(404);
    const cashier = await signedInStaff("cashier", "lounge-cashier-2@example.et");
    expect((await change(reservation.id, changeOf(reservation, {}), cashier.cookie)).status).toBe(
      403,
    );
  });
});

describe("Default reservation length", () => {
  const settings = () => call("GET", "/api/v1/lounge/settings", waiter.cookie);

  it("Admin changes the default: new bookings get 3 hours, existing ones keep their end", async () => {
    const table = await freshTable();
    const before = await booked({ tableId: table.id, date: saturday, time: "12:00" }, desk.cookie);
    expect(before.minutes).toBe(120);

    const current = await dataOf<LoungeSettingsView>(await settings());
    expect(current.reservationDefaultMinutes).toBe(120);
    const response = await call("PATCH", "/api/v1/lounge/settings", admin.cookie, {
      reservationDefaultMinutes: 180,
      version: current.version,
    });
    expect(response.status).toBe(200);
    const saved = await dataOf<LoungeSettingsView>(response);
    expect(saved.reservationDefaultMinutes).toBe(180);
    expect(saved.version).toBe(current.version + 1);

    const after = await booked({ tableId: table.id, date: saturday, time: "16:00" }, desk.cookie);
    expect(after.minutes).toBe(180);
    expect(await db.reservation.findUnique({ where: { id: before.id } })).toMatchObject({
      endsAt: new Date(before.endsAt),
    });

    const [entry] = await auditEntries("settings.lounge-changed", admin.id);
    expect(entry).toMatchObject({
      entityType: "settings",
      before: { reservationDefaultMinutes: 120 },
      after: { reservationDefaultMinutes: 180 },
    });

    const stale = await call("PATCH", "/api/v1/lounge/settings", admin.cookie, {
      reservationDefaultMinutes: 150,
      version: current.version,
    });
    expect(stale.status).toBe(409);
    expect((await errorOf(stale)).code).toBe("record_changed");
  });

  it("refuses a length out of range or off the 15-minute steps, and anyone but admin", async () => {
    const { version } = await dataOf<LoungeSettingsView>(await settings());
    for (const reservationDefaultMinutes of [20, 725, 100]) {
      const response = await call("PATCH", "/api/v1/lounge/settings", admin.cookie, {
        reservationDefaultMinutes,
        version,
      });
      expect(response.status).toBe(422);
    }
    const desks = await call("PATCH", "/api/v1/lounge/settings", desk.cookie, {
      reservationDefaultMinutes: 60,
      version,
    });
    expect(desks.status).toBe(403);
    const cashier = await signedInStaff("cashier", "lounge-cashier-3@example.et");
    expect((await call("GET", "/api/v1/lounge/settings", cashier.cookie)).status).toBe(403);
  });
});
