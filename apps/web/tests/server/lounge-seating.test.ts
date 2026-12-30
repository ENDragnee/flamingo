import type {
  NotificationView,
  RealtimeEvent,
  ReservationView,
  SeatableTable,
} from "@waldo/contracts";
import { userTopic } from "@waldo/contracts";
import { openBillForSeating } from "@waldo/core/service";
import { withTx } from "@waldo/db";
import { newId } from "@waldo/shared";
import { afterAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { auditEntries, signedInStaff } from "./helpers";
import { book as bookThroughApi, lettingGoTogether, localOf } from "./lounge-booking-helpers";
import { call, dataOf, errorOf, listen, openBill, openDay } from "./service-helpers";
import { addSection, addTable, hoursFromNow, put } from "./venue-helpers";

/**
 * Seating (FEATURE-0503, tasks 3.1 to 3.5; lounge-reservations spec, "Seat a
 * reservation" and "Section reservations"; EPIC-05/D8, D13, D14) through the
 * mounted `/api` route, against a real database. The tests run in order: the
 * first runs before the day is open.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "seat-boss@example.et");
const cashier = await signedInStaff("cashier", "seat-cashier@example.et");
const desk = await signedInStaff("front_desk", "seat-desk@example.et");
const abel = await signedInStaff("waiter", "seat-abel@example.et");
const hana = await signedInStaff("waiter", "seat-hana@example.et");
const bartender = await signedInStaff("bartender", "seat-bar@example.et");

const vip = await addSection("VIP", admin.cookie);
const lounge = await addSection("Lounge", admin.cookie);
const terrace = await addSection("Terrace", admin.cookie);
const v1 = await addTable(vip.id, "V1", admin.cookie, 6);
const v2 = await addTable(vip.id, "V2", admin.cookie, 6);
const v3 = await addTable(vip.id, "V3", admin.cookie, 6);
const v4 = await addTable(vip.id, "V4", admin.cookie, 6);
const v5 = await addTable(vip.id, "V5", admin.cookie, 6);
const l1 = await addTable(lounge.id, "L1", admin.cookie, 4);
const l2 = await addTable(lounge.id, "L2", admin.cookie, 4);
const l3 = await addTable(lounge.id, "L3", admin.cookie, 2);
const t1 = await addTable(terrace.id, "T1", admin.cookie, 4);
const t2 = await addTable(terrace.id, "T2", admin.cookie, 4);
const t3 = await addTable(terrace.id, "T3", admin.cookie, 4);
const t4 = await addTable(terrace.id, "T4", admin.cookie, 4);

// V1 and V3 belong to Abel.
for (const table of [v1, v3]) {
  const response = await put(
    `/api/v1/venue/tables/${table.id}/waiter`,
    { waiterId: abel.id, version: table.version },
    admin.cookie,
  );
  if (response.status !== 200) throw new Error(`Assigning ${table.label}: ${response.status}`);
}

/** A booked reservation, written straight to the database (FEATURE-0502 owns booking). */
async function book(
  place: { tableId: string } | { sectionId: string },
  {
    guestName = "Saba",
    partySize = 6,
    startsAt = hoursFromNow(1),
    endsAt = hoursFromNow(3),
  }: { guestName?: string; partySize?: number; startsAt?: Date; endsAt?: Date } = {},
) {
  return db.reservation.create({
    data: {
      id: newId(),
      guestName,
      phone: "+251911000000",
      partySize,
      startsAt,
      endsAt,
      ...place,
      createdById: desk.id,
    },
  });
}

const seat = (id: string, body: unknown, cookie: string, key?: string) =>
  call("POST", `/api/v1/reservations/${id}/seat`, cookie, body, key);
const tablesFor = async (id: string, cookie = desk.cookie) => {
  const response = await call("GET", `/api/v1/reservations/${id}/tables`, cookie);
  expect(response.status).toBe(200);
  return dataOf<SeatableTable[]>(response);
};
const openBills = (tableId: string) => db.bill.count({ where: { tableId, status: "open" } });
const statusOf = async (id: string) =>
  (await db.reservation.findUniqueOrThrow({ where: { id } })).status;

describe("Day not open", () => {
  it("openBillForSeating needs the open business day", async () => {
    const ctx = { clock: { now: () => new Date() }, events: { add: () => undefined } };
    const result = await withTx(db, (tx) =>
      openBillForSeating(ctx as never, tx, { tableId: t4.id, ownerId: abel.id }),
    );
    expect(result).toMatchObject({ ok: false, error: { details: { reason: "day_not_open" } } });
    expect(await openBills(t4.id)).toBe(0);
  });

  it("seating before the cashier opens the day is refused and leaves the reservation booked", async () => {
    const saba = await book({ tableId: v2.id });
    const response = await seat(saba.id, { tableId: v2.id, ownerId: hana.id }, desk.cookie);
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      message: "The day has not been opened yet. Ask the cashier.",
      details: { reason: "day_not_open" },
    });
    expect(await statusOf(saba.id)).toBe("booked");
    expect(await db.bill.count()).toBe(0);
    await db.reservation.delete({ where: { id: saba.id } });
  });

  it("the cashier opens the day", async () => {
    expect((await openDay(cashier.cookie)).status).toBe("open");
  });
});

describe("openBillForSeating", () => {
  const ctx = { clock: { now: () => new Date() }, events: { add: () => undefined } };

  it("opens a table bill owned by the given waiter", async () => {
    const result = await withTx(db, (tx) =>
      openBillForSeating(ctx as never, tx, { tableId: t4.id, ownerId: hana.id }),
    );
    expect(result.ok).toBe(true);
    const bill = await db.bill.findFirstOrThrow({ where: { tableId: t4.id, status: "open" } });
    expect(bill).toMatchObject({ kind: "table", ownerId: hana.id });
  });

  it("refuses a table with an open bill with table_has_bill", async () => {
    const result = await withTx(db, (tx) =>
      openBillForSeating(ctx as never, tx, { tableId: t4.id, ownerId: abel.id }),
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: "conflict", details: { reason: "table_has_bill" } },
    });
    expect(await openBills(t4.id)).toBe(1);
  });

  it("two at once: one bill, and the other is refused without aborting its transaction", async () => {
    const tableId = t3.id;
    const attempt = () =>
      withTx(db, async (tx) => {
        const result = await openBillForSeating(ctx as never, tx, { tableId, ownerId: abel.id });
        // The transaction still works after a refusal.
        await tx.bill.count();
        return result;
      });
    const results = await Promise.all([attempt(), attempt()]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.find((result) => !result.ok)).toMatchObject({
      error: { details: { reason: "table_has_bill" } },
    });
    expect(await openBills(tableId)).toBe(1);
  });
});

describe("Seat a reservation", () => {
  it("Guest arrives: a waiter seats Saba at V1, which has an open bill, and the reservation shows seated", async () => {
    const saba = await book({ tableId: v1.id });
    const { heard, stop } = listen(["lounge", "floor", "cashier", userTopic(abel.id)]);
    const response = await seat(saba.id, { tableId: v1.id }, abel.cookie);
    stop();
    expect(response.status).toBe(200);
    const seated = await dataOf<ReservationView>(response);
    expect(seated).toMatchObject({
      id: saba.id,
      status: "seated",
      table: { id: v1.id, label: "V1" },
      section: { id: vip.id },
      seatedAt: expect.any(String),
    });
    const bill = await db.bill.findFirstOrThrow({ where: { tableId: v1.id, status: "open" } });
    expect(seated.billId).toBe(bill.id);
    expect(bill.ownerId).toBe(abel.id);
    expect(await db.reservation.findUniqueOrThrow({ where: { id: saba.id } })).toMatchObject({
      seatedById: abel.id,
      billId: bill.id,
    });

    // The waiter seated their own table: no notification.
    expect(heard).toEqual(
      expect.arrayContaining<[string, RealtimeEvent]>([
        ["lounge", { type: "reservation.changed", id: saba.id }],
        ["floor", { type: "reservation.changed", id: saba.id }],
        ["floor", { type: "bill.changed", id: bill.id }],
        ["cashier", { type: "bill.changed", id: bill.id }],
      ]),
    );
    expect(heard.filter(([topic]) => topic === userTopic(abel.id))).toEqual([]);

    const [entry] = await auditEntries("reservation.seated", abel.id);
    expect(entry).toMatchObject({
      entityType: "reservation",
      entityId: saba.id,
      before: { status: "booked", table: "V1" },
      after: {
        status: "seated",
        table: "V1",
        billId: bill.id,
        owner: "seat-abel",
        ownerId: abel.id,
      },
    });
  });

  it("a seated reservation cannot be seated again", async () => {
    const seated = await db.reservation.findFirstOrThrow({ where: { tableId: v1.id } });
    const response = await seat(seated.id, { tableId: v2.id }, desk.cookie);
    expect(response.status).toBe(409);
    expect((await errorOf(response)).details).toMatchObject({ reason: "not_booked" });
  });

  it("Front desk seats a waiter's table: the bill is Abel's and Abel is told", async () => {
    const saba = await book({ tableId: v3.id });
    const { heard, stop } = listen([userTopic(abel.id)]);
    const response = await seat(saba.id, { tableId: v3.id }, desk.cookie);
    stop();
    expect(response.status).toBe(200);
    const seated = await dataOf<ReservationView>(response);
    expect(await db.bill.findUniqueOrThrow({ where: { id: seated.billId! } })).toMatchObject({
      ownerId: abel.id,
      tableId: v3.id,
    });
    const notice = await db.notification.findFirstOrThrow({
      where: { recipientId: abel.id, kind: "reservation_seated" },
    });
    expect(notice).toMatchObject({
      title: "V3: Saba, party of 6, is seated",
      href: `/floor/bills/${seated.billId}`,
      entityType: "reservation",
      entityId: saba.id,
    });
    expect(heard.map(([topic, event]) => [topic, event.type])).toEqual([
      [userTopic(abel.id), "notification.changed"],
    ]);
    const [entry] = await auditEntries("reservation.seated", desk.id);
    expect(entry?.after).toMatchObject({ owner: "seat-abel", ownerId: abel.id });
  });

  it("front desk seating an unassigned table must name a waiter on shift", async () => {
    const guest = await book({ tableId: v2.id }, { guestName: "Dawit" });
    const asked = await seat(guest.id, { tableId: v2.id }, desk.cookie);
    expect(asked.status).toBe(422);
    expect(await errorOf(asked)).toMatchObject({
      code: "validation",
      details: { fields: [{ field: "ownerId", messages: ["Who is serving this table?"] }] },
    });

    const notAWaiter = await seat(guest.id, { tableId: v2.id, ownerId: bartender.id }, desk.cookie);
    expect(notAWaiter.status).toBe(422);
    expect((await errorOf(notAWaiter)).details?.fields).toEqual([
      { field: "ownerId", messages: ["Choose a waiter who is on shift"] },
    ]);
    expect(await openBills(v2.id)).toBe(0);
    expect(await statusOf(guest.id)).toBe("booked");

    const response = await seat(guest.id, { tableId: v2.id, ownerId: hana.id }, desk.cookie);
    expect(response.status).toBe(200);
    const seated = await dataOf<ReservationView>(response);
    expect((await db.bill.findUniqueOrThrow({ where: { id: seated.billId! } })).ownerId).toBe(
      hana.id,
    );
    expect(
      await db.notification.count({ where: { recipientId: hana.id, kind: "reservation_seated" } }),
    ).toBe(1);
  });

  it("a waiter seating an unassigned table owns its bill", async () => {
    const guest = await book({ tableId: v4.id }, { guestName: "Meron" });
    const response = await seat(guest.id, { tableId: v4.id }, hana.cookie);
    expect(response.status).toBe(200);
    const seated = await dataOf<ReservationView>(response);
    expect((await db.bill.findUniqueOrThrow({ where: { id: seated.billId! } })).ownerId).toBe(
      hana.id,
    );
  });

  it("Too early: a reservation starting in 4 hours cannot be seated yet, and one that has ended cannot either", async () => {
    const later = await book(
      { tableId: v5.id },
      { startsAt: hoursFromNow(4), endsAt: hoursFromNow(6) },
    );
    const early = await seat(later.id, { tableId: v5.id }, abel.cookie);
    expect(early.status).toBe(409);
    expect((await errorOf(early)).details).toMatchObject({ reason: "not_seatable_now" });

    const gone = await book(
      { tableId: v5.id },
      { startsAt: hoursFromNow(-3), endsAt: hoursFromNow(-1) },
    );
    const late = await seat(gone.id, { tableId: v5.id }, abel.cookie);
    expect(late.status).toBe(409);
    expect((await errorOf(late)).details).toMatchObject({ reason: "not_seatable_now" });
    expect(await openBills(v5.id)).toBe(0);
  });

  it("needs lounge.reservation.seat", async () => {
    const guest = await book({ tableId: t1.id }, { guestName: "Yonas", partySize: 2 });
    expect((await seat(guest.id, { tableId: t1.id }, bartender.cookie)).status).toBe(403);
    expect(
      (await call("GET", `/api/v1/reservations/${guest.id}/tables`, bartender.cookie)).status,
    ).toBe(403);
    await db.reservation.delete({ where: { id: guest.id } });
  });

  it("an unknown reservation is not found", async () => {
    const response = await seat(newId(), { tableId: t1.id }, desk.cookie);
    expect(response.status).toBe(404);
  });
});

describe("Section reservations", () => {
  it("Seat a section booking: only free Lounge tables are offered", async () => {
    const party = await book({ sectionId: lounge.id }, { guestName: "Lulit", partySize: 3 });
    // L2 is taken by an open bill.
    await openBill(l2.id, hana.cookie);
    const tables = await tablesFor(party.id);
    expect(tables.map((table) => table.label)).toEqual(["L1", "L3"]);
    expect(tables[0]).toMatchObject({
      section: { id: lounge.id, name: "Lounge" },
      waiter: null,
      booked: false,
      overCapacity: false,
    });
    expect(tables[1]).toMatchObject({ label: "L3", seats: 2, overCapacity: true });
  });

  it("Table from another section: a Lounge booking at a Terrace table is refused", async () => {
    const party = await db.reservation.findFirstOrThrow({ where: { guestName: "Lulit" } });
    const response = await seat(party.id, { tableId: t1.id, ownerId: hana.id }, desk.cookie);
    expect(response.status).toBe(422);
    expect((await errorOf(response)).details?.fields).toEqual([
      { field: "tableId", messages: ["Choose a table in Lounge"] },
    ]);
    expect(await openBills(t1.id)).toBe(0);
  });

  it("a section booking is seated at a free table of its section and keeps its section", async () => {
    const party = await db.reservation.findFirstOrThrow({ where: { guestName: "Lulit" } });
    const response = await seat(party.id, { tableId: l1.id, ownerId: hana.id }, desk.cookie);
    expect(response.status).toBe(200);
    expect(await dataOf<ReservationView>(response)).toMatchObject({
      status: "seated",
      place: "section",
      section: { id: lounge.id },
      table: { id: l1.id, label: "L1" },
    });
  });
});

describe("Booked table still occupied", () => {
  it("seating at a table with an open bill is refused with table_has_bill and leaves no new bill", async () => {
    // L2 has Hana's open bill from the section test.
    const guest = await book({ tableId: l2.id }, { guestName: "Kidist", partySize: 2 });
    const response = await seat(guest.id, { tableId: l2.id, ownerId: abel.id }, desk.cookie);
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      details: { reason: "table_has_bill" },
    });
    expect(await openBills(l2.id)).toBe(1);
    expect(await statusOf(guest.id)).toBe("booked");
  });

  it("staff can pick another free table: the list leaves out tables with a bill or an overlapping booking, the right section first", async () => {
    const guest = await db.reservation.findFirstOrThrow({ where: { guestName: "Kidist" } });
    // T2 is booked for someone else in the same window.
    await book({ tableId: t2.id }, { guestName: "Abebe", partySize: 2 });
    const tables = await tablesFor(guest.id);
    const labels = tables.map((table) => table.label);
    // Lounge first (L1 is seated, L2 has a bill), then the rest in floor order.
    expect(labels).toEqual(["L3", "V5", "T1"]);
    expect(labels).not.toContain("T2");
    expect(labels).not.toContain("T4");

    const response = await seat(guest.id, { tableId: l3.id }, hana.cookie);
    expect(response.status).toBe(200);
    expect(await dataOf<ReservationView>(response)).toMatchObject({ table: { label: "L3" } });
    const entries = await auditEntries("reservation.seated", hana.id);
    expect(entries.find((entry) => entry.entityId === guest.id)?.after).toMatchObject({
      table: "L3",
      bookedTable: "L2",
    });
  });

  it("a table with an overlapping booking is refused with the clash, and no bill is opened", async () => {
    const guest = await book({ tableId: t1.id }, { guestName: "Tsion", partySize: 2 });
    const response = await seat(guest.id, { tableId: t2.id, ownerId: hana.id }, desk.cookie);
    expect(response.status).toBe(409);
    const error = await errorOf(response);
    expect(error.message).toMatch(/^T2 is booked for Abebe from \d\d:\d\d to \d\d:\d\d\./);
    expect(error.details).toMatchObject({
      reason: "overlap",
      clash: { guestName: "Abebe" },
    });
    expect(await openBills(t2.id)).toBe(0);
    expect(await statusOf(guest.id)).toBe("booked");
  });

  it("a party larger than the table asks first, and seats with the confirmation", async () => {
    const guest = await db.reservation.findFirstOrThrow({ where: { guestName: "Tsion" } });
    await db.reservation.update({ where: { id: guest.id }, data: { partySize: 5 } });
    const asked = await seat(guest.id, { tableId: t1.id, ownerId: hana.id }, desk.cookie);
    expect(asked.status).toBe(409);
    expect(await errorOf(asked)).toMatchObject({
      message: "T1 seats 4. Seat 5 there anyway?",
      details: { reason: "over_capacity", seats: 4, partySize: 5 },
    });
    expect(await openBills(t1.id)).toBe(0);

    const response = await seat(
      guest.id,
      { tableId: t1.id, ownerId: hana.id, confirmOverCapacity: true },
      desk.cookie,
    );
    expect(response.status).toBe(200);
    expect(await dataOf<ReservationView>(response)).toMatchObject({ overCapacityOk: true });
  });
});

describe("Idempotency-Key", () => {
  it("a repeated seat with the same key opens one bill and answers the same", async () => {
    const guest = await book({ tableId: v5.id }, { guestName: "Ruth", partySize: 4 });
    const key = `seat-${guest.id}`;
    const first = await seat(guest.id, { tableId: v5.id, ownerId: abel.id }, desk.cookie, key);
    expect(first.status).toBe(200);
    const again = await seat(guest.id, { tableId: v5.id, ownerId: abel.id }, desk.cookie, key);
    expect(again.status).toBe(200);
    expect(again.headers.get("idempotent-replayed")).toBe("true");
    expect((await dataOf<ReservationView>(again)).billId).toBe(
      (await dataOf<ReservationView>(first)).billId,
    );
    expect(await openBills(v5.id)).toBe(1);
    expect(await auditEntries("reservation.seated", desk.id)).toHaveLength(5);
  });

  it("two staff seating one reservation at once: one seat and one bill", async () => {
    const guest = await book({ sectionId: terrace.id }, { guestName: "Selam", partySize: 2 });
    await db.reservation.deleteMany({ where: { guestName: "Abebe" } });
    const [first, second] = await Promise.all([
      seat(guest.id, { tableId: t2.id, ownerId: abel.id }, desk.cookie),
      seat(guest.id, { tableId: t2.id, ownerId: hana.id }, admin.cookie),
    ]);
    expect([first.status, second.status].sort()).toEqual([200, 409]);
    const refused = first.status === 409 ? first : second;
    expect((await errorOf(refused)).details).toMatchObject({ reason: "not_booked" });
    expect(await openBills(t2.id)).toBe(1);
  });

  it("a party seated at a table booked at the same moment: one of the two gets it, the other the clash", async () => {
    for (let round = 0; round < 3; round += 1) {
      const table = await addTable(terrace.id, `Race ${round}`, admin.cookie, 4);
      const party = await book({ sectionId: terrace.id }, { guestName: "Marta", partySize: 2 });
      const { answers, pastTheCheck } = await lettingGoTogether(() => [
        seat(party.id, { tableId: table.id, ownerId: abel.id }, desk.cookie),
        bookThroughApi(
          { guestName: "Dawit", tableId: table.id, ...localOf(hoursFromNow(2)) },
          admin.cookie,
        ),
      ]);
      const [seated, saved] = answers;
      expect([
        [200, 409],
        [409, 201],
      ]).toContainEqual([seated.status, saved.status]);
      expect(pastTheCheck).toBe(1);
      const [won, lost] = seated.status === 200 ? [seated, saved] : [saved, seated];
      const winner = await dataOf<ReservationView>(won);
      expect(await errorOf(lost)).toMatchObject({
        details: { reason: "overlap", clash: { id: winner.id, guestName: winner.guestName } },
      });
      // A refused seat leaves no bill.
      expect(await openBills(table.id)).toBe(seated.status === 200 ? 1 : 0);
    }
  });

  it("the waiter's inbox lists the seated notification", async () => {
    const response = await call("GET", "/api/v1/notifications", abel.cookie);
    expect(response.status).toBe(200);
    const notices = await dataOf<NotificationView[]>(response);
    expect(notices.map((notice) => notice.title)).toContain("V5: Ruth, party of 4, is seated");
  });
});
