import type { BillView, DayClosePreview, ReservationView, TableBoard } from "@waldo/contracts";
import { settleCharge } from "@waldo/core/billing";
import { newId } from "@waldo/shared";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { clock } from "@/server/clock";
import { gatewayContext } from "@/server/context";
import { db } from "@/server/db";
import { payments } from "@/server/payments";
import { auditEntries, putFlag, signedInStaff } from "./helpers";
import { payCash, serveRound, viewOf, type Cookies } from "./billing-helpers";
import { chargeOf, PHONE, refOf, startCharge } from "./charges-helpers";
import {
  call,
  dataOf,
  errorOf,
  listen,
  menuItem,
  openBill,
  openDay,
  sendRound,
} from "./service-helpers";
import { addSection, addTable } from "./venue-helpers";

/**
 * How a reservation ends (FEATURE-0504, tasks 4.1 to 4.5; lounge-reservations
 * spec "Reservation end states"; EPIC-05/D9, D10, D13, D14) through the
 * mounted `/api` route against a real database, with a fixed clock. The
 * booking and seating routes are other features', so reservations are
 * written straight to the database in the state each test needs.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

/** Tonight, 19:00 in Addis Ababa. Each test may move it. */
const TONIGHT = new Date("2027-01-08T19:00:00+03:00");
let now = TONIGHT;
const minutes = (n: number) => new Date(TONIGHT.getTime() + n * 60_000);
beforeEach(() => {
  now = TONIGHT;
  vi.spyOn(clock, "now").mockImplementation(() => now);
});
afterEach(() => {
  vi.restoreAllMocks();
});

vi.spyOn(clock, "now").mockImplementation(() => now);
const admin = await signedInStaff("admin", "end-boss@example.et");
const frontDesk = await signedInStaff("front_desk", "end-desk@example.et");
const waiter = await signedInStaff("waiter", "end-waiter@example.et");
const cashier = await signedInStaff("cashier", "end-cashier@example.et");
const bartender = await signedInStaff("bartender", "end-bar@example.et");
const kitchen = await signedInStaff("kitchen", "end-kitchen@example.et");
await openDay(cashier.cookie);
const beer = await menuItem(admin.cookie, "St. George", "bar", 12_000);
const vip = await addSection("VIP", admin.cookie);
vi.restoreAllMocks();

const cookies: Cookies = {
  owner: waiter.cookie,
  cashier: cashier.cookie,
  bar: bartender.cookie,
  kitchen: kitchen.cookie,
};

/** A booked reservation for `tableId`, from `start` minutes after 19:00 for two hours. */
async function booked(tableId: string, start = 0, guestName = "Saba Girma") {
  return db.reservation.create({
    data: {
      guestName,
      phone: "0911 223 344",
      partySize: 4,
      startsAt: minutes(start),
      endsAt: minutes(start + 120),
      tableId,
      createdById: frontDesk.id,
    },
    select: { id: true, startsAt: true, endsAt: true },
  });
}

/** A reservation seated at a new table in VIP at 19:00, with its open bill (the waiter's). */
async function seated(label: string) {
  const table = await addTable(vip.id, label, admin.cookie);
  const bill = await openBill(table.id, waiter.cookie);
  const reservation = await db.reservation.create({
    data: {
      guestName: `Guest at ${label}`,
      phone: "0911 556 677",
      partySize: 4,
      startsAt: minutes(0),
      endsAt: minutes(120),
      tableId: table.id,
      status: "seated",
      billId: bill.id,
      seatedAt: minutes(0),
      seatedById: frontDesk.id,
      createdById: frontDesk.id,
    },
    select: { id: true },
  });
  return { table, bill, reservation };
}

/** The audit entries of one action on one reservation. */
const entriesOn = async (action: string, actorId: string, id: string) =>
  (await auditEntries(action, actorId)).filter((entry) => entry.entityId === id);
const reservationRow = (id: string) => db.reservation.findUniqueOrThrow({ where: { id } });
const cancel = (id: string, body: unknown = {}, cookie = frontDesk.cookie, key?: string) =>
  call("POST", `/api/v1/reservations/${id}/cancel`, cookie, body, key);
const noShow = (id: string, cookie = frontDesk.cookie, key?: string) =>
  call("POST", `/api/v1/reservations/${id}/no-show`, cookie, undefined, key);
const left = (id: string, cookie = waiter.cookie, key?: string) =>
  call("POST", `/api/v1/reservations/${id}/left`, cookie, undefined, key);
/** Another live booking over the same window: the exclusion constraint refuses it unless the table is free. */
const bookAgain = (tableId: string, start = 0) => booked(tableId, start, "Next guest");
const onBoard = async (tableId: string) =>
  (await dataOf<TableBoard>(await call("GET", "/api/v1/floor", waiter.cookie))).sections
    .flatMap((section) => section.tables)
    .find((t) => t.id === tableId)!;

describe("Cancel", () => {
  it("Guest cancels: front desk cancels Saba's booking, it shows cancelled and V1 is free then", async () => {
    const v1 = await addTable(vip.id, "V1", admin.cookie);
    const saba = await booked(v1.id, 60);
    await expect(bookAgain(v1.id, 60)).rejects.toThrow();

    const { heard, stop } = listen(["lounge", "floor"]);
    const response = await cancel(saba.id, { note: "  Called to cancel  " });
    stop();
    expect(response.status).toBe(200);
    const view = await dataOf<ReservationView>(response);
    expect(view).toMatchObject({ id: saba.id, status: "cancelled", endedAt: now.toISOString() });
    expect(view.note).toBeNull();
    expect(await reservationRow(saba.id)).toMatchObject({ status: "cancelled", endedAt: now });
    expect(heard).toEqual([
      ["lounge", { type: "reservation.changed", id: saba.id }],
      ["floor", { type: "reservation.changed", id: saba.id }],
    ]);

    const [entry] = await entriesOn("reservation.cancelled", frontDesk.id, saba.id);
    expect(entry).toMatchObject({
      entityType: "reservation",
      entityId: saba.id,
      before: { status: "booked", guestName: "Saba Girma", phone: "0911 223 344" },
      after: { status: "cancelled", note: "Called to cancel" },
    });

    // V1 is free for that time.
    await expect(bookAgain(v1.id, 60)).resolves.toBeTruthy();
  });

  it("a replayed cancel with the same Idempotency-Key answers the same and ends it once", async () => {
    const table = await addTable(vip.id, "V2", admin.cookie);
    const reservation = await booked(table.id);
    const key = newId();
    const first = await cancel(reservation.id, { note: "Weak Wi-Fi" }, frontDesk.cookie, key);
    const replay = await cancel(reservation.id, { note: "Weak Wi-Fi" }, frontDesk.cookie, key);
    expect(first.status).toBe(200);
    expect(replay.status).toBe(200);
    expect(await dataOf<ReservationView>(replay)).toEqual(await dataOf<ReservationView>(first));
    expect(await entriesOn("reservation.cancelled", frontDesk.id, reservation.id)).toHaveLength(1);

    // Without the key, a second cancel is refused: it is no longer booked.
    const again = await cancel(reservation.id);
    expect(again.status).toBe(409);
    expect((await errorOf(again)).details).toEqual({ reason: "not_booked" });
  });

  it("a seated reservation cannot be cancelled", async () => {
    const { reservation, bill } = await seated("V3");
    const refused = await cancel(reservation.id);
    expect(refused.status).toBe(409);
    expect((await errorOf(refused)).details).toEqual({ reason: "not_booked" });
    expect((await reservationRow(reservation.id)).status).toBe("seated");
    // Leave the table free for the day close.
    expect((await left(reservation.id)).status).toBe(200);
    expect((await db.bill.findUniqueOrThrow({ where: { id: bill.id } })).status).toBe("voided");
  });

  it("needs lounge.reservation.book and a reservation that exists", async () => {
    const table = await addTable(vip.id, "V4", admin.cookie);
    const reservation = await booked(table.id);
    expect((await cancel(reservation.id, {}, bartender.cookie)).status).toBe(403);
    expect((await cancel(newId())).status).toBe(404);
    expect((await cancel("not-an-id")).status).toBe(404);
    expect((await cancel(reservation.id, { note: "x".repeat(501) })).status).toBe(422);
    // A waiter books, so a waiter may cancel too (D12).
    expect((await cancel(reservation.id, {}, waiter.cookie)).status).toBe(200);
  });
});

describe("No-show", () => {
  it("No-show before the start: a 21:00 reservation cannot be marked a no-show at 20:45", async () => {
    const table = await addTable(vip.id, "N1", admin.cookie);
    const reservation = await booked(table.id, 120);
    now = minutes(105);
    const refused = await noShow(reservation.id);
    expect(refused.status).toBe(409);
    expect((await errorOf(refused)).details).toEqual({ reason: "not_started" });
    expect((await reservationRow(reservation.id)).status).toBe("booked");
    // At the start itself it has not passed yet.
    now = minutes(120);
    expect((await errorOf(await noShow(reservation.id))).details).toEqual({
      reason: "not_started",
    });
  });

  it("Guest does not come: marked 30 minutes after the start, it shows no-show and its table is free", async () => {
    const table = await addTable(vip.id, "N2", admin.cookie);
    const reservation = await booked(table.id, 120);
    now = minutes(150);
    const { heard, stop } = listen(["lounge", "floor"]);
    const response = await noShow(reservation.id);
    stop();
    expect(response.status).toBe(200);
    expect(await dataOf<ReservationView>(response)).toMatchObject({
      status: "no_show",
      late: false,
      endedAt: now.toISOString(),
    });
    expect(heard).toHaveLength(2);
    const [entry] = await entriesOn("reservation.no-show", frontDesk.id, reservation.id);
    expect(entry).toMatchObject({
      entityId: reservation.id,
      before: { status: "booked" },
      after: { status: "no_show" },
    });
    await expect(bookAgain(table.id, 120)).resolves.toBeTruthy();

    const twice = await noShow(reservation.id);
    expect(twice.status).toBe(409);
    expect((await errorOf(twice)).details).toEqual({ reason: "not_booked" });
  });

  it("a cancelled reservation cannot be marked a no-show, and a seated one is not_booked", async () => {
    const table = await addTable(vip.id, "N3", admin.cookie);
    const reservation = await booked(table.id, -60);
    expect((await cancel(reservation.id)).status).toBe(200);
    expect((await errorOf(await noShow(reservation.id))).details).toEqual({
      reason: "not_booked",
    });
    const { reservation: seatedOne } = await seated("N4");
    expect((await errorOf(await noShow(seatedOne.id))).details).toEqual({ reason: "not_booked" });
    expect((await left(seatedOne.id)).status).toBe(200);
  });
});

describe("Completed with the bill", () => {
  it("Bill paid: when the last part of a seated reservation's bill is paid, it shows completed", async () => {
    const { bill, reservation } = await seated("B1");
    await serveRound(bill.id, [[beer.serveId, 2]], cookies);
    const [part] = (await viewOf(bill.id, waiter.cookie)).parts;
    now = minutes(90);
    const { heard, stop } = listen(["lounge", "floor"]);
    await payCash(part!.id, waiter.cookie);
    stop();
    expect(await reservationRow(reservation.id)).toMatchObject({
      status: "completed",
      endedAt: now,
    });
    expect(heard).toEqual(
      expect.arrayContaining([
        ["lounge", { type: "reservation.changed", id: reservation.id }],
        ["floor", { type: "reservation.changed", id: reservation.id }],
      ]),
    );
    // Completing with the bill is not audited (D9).
    expect(
      await db.auditEntry.count({ where: { entityType: "reservation", entityId: reservation.id } }),
    ).toBe(0);
  });

  it("a settled charge on the last part completes it too", async () => {
    const { bill, reservation } = await seated("B4");
    await serveRound(bill.id, [[beer.serveId, 1]], cookies);
    const [part] = (await viewOf(bill.id, waiter.cookie)).parts;
    const started = await startCharge(
      part!.id,
      { method: "telebirr", phone: PHONE.pays },
      waiter.cookie,
    );
    expect(started.status).toBe(201);
    const charge = await chargeOf(started);
    now = new Date(now.getTime() + 5_000);
    const result = await payments.registry.get("simulated")!.verify(await refOf(charge.id));
    expect((await settleCharge(gatewayContext(), charge.id, result)).outcome).toBe("settled");
    expect((await db.bill.findUniqueOrThrow({ where: { id: bill.id } })).status).toBe("paid");
    expect(await reservationRow(reservation.id)).toMatchObject({
      status: "completed",
      endedAt: now,
    });
  });

  it("a voided bill completes its reservation too", async () => {
    const { bill, reservation } = await seated("B2");
    await sendRound(bill.id, [[beer.serveId, 1]], waiter.cookie);
    const voided = await call("POST", `/api/v1/bills/${bill.id}/void`, admin.cookie, {
      reason: "Opened on the wrong table",
    });
    expect(voided.status).toBe(200);
    expect(await reservationRow(reservation.id)).toMatchObject({ status: "completed" });
  });

  it("a bill with no reservation is paid as before and touches no reservation", async () => {
    const table = await addTable(vip.id, "B3", admin.cookie);
    const later = await booked(table.id, 240, "Later guest");
    const bill = await openBill(table.id, waiter.cookie);
    await serveRound(bill.id, [[beer.serveId, 1]], cookies);
    const [part] = (await viewOf(bill.id, waiter.cookie)).parts;
    const { heard, stop } = listen(["lounge", "floor"]);
    await payCash(part!.id, waiter.cookie);
    stop();
    expect((await db.bill.findUniqueOrThrow({ where: { id: bill.id } })).status).toBe("paid");
    expect(heard.filter(([, event]) => event.type === "reservation.changed")).toEqual([]);
    expect(await reservationRow(later.id)).toMatchObject({ status: "booked", endedAt: null });
  });
});

describe("Left without ordering", () => {
  it("closes the empty bill, frees the table and completes the reservation", async () => {
    const { table, bill, reservation } = await seated("L1");
    // An empty draft: a line added, then taken off again.
    const added = await call("POST", `/api/v1/bills/${bill.id}/draft/items`, waiter.cookie, {
      serveId: beer.serveId,
      quantity: 1,
    });
    const line = (await dataOf<BillView>(added)).rounds[0]!.items[0]!;
    expect(
      (await call("DELETE", `/api/v1/bills/${bill.id}/draft/items/${line.id}`, waiter.cookie))
        .status,
    ).toBe(200);
    expect((await onBoard(table.id)).bill).not.toBeNull();

    now = minutes(20);
    const { heard, stop } = listen(["lounge", "floor", "cashier"]);
    const response = await left(reservation.id);
    stop();
    expect(response.status).toBe(200);
    expect(await dataOf<ReservationView>(response)).toMatchObject({
      status: "completed",
      billId: bill.id,
      endedAt: now.toISOString(),
    });
    expect(await db.bill.findUniqueOrThrow({ where: { id: bill.id } })).toMatchObject({
      status: "voided",
      voidReason: "Left without ordering",
      voidedById: waiter.id,
      closedAt: now,
    });
    expect(await db.round.count({ where: { billId: bill.id } })).toBe(0);
    expect((await onBoard(table.id)).bill).toBeNull();
    expect(heard).toEqual(
      expect.arrayContaining([
        ["floor", { type: "bill.changed", id: bill.id }],
        ["cashier", { type: "bill.changed", id: bill.id }],
        ["lounge", { type: "reservation.changed", id: reservation.id }],
        ["floor", { type: "reservation.changed", id: reservation.id }],
      ]),
    );
    expect(heard).toHaveLength(4);

    const [entry] = await entriesOn("reservation.left", waiter.id, reservation.id);
    expect(entry).toMatchObject({
      entityType: "reservation",
      entityId: reservation.id,
      before: { status: "seated", billId: bill.id },
      after: { status: "completed", billId: bill.id, billStatus: "voided" },
    });
    expect(await auditEntries("bill.voided", waiter.id)).toEqual([]);

    const again = await left(reservation.id);
    expect(again.status).toBe(409);
  });

  it("a bill with a sent round is refused with bill_has_rounds and nothing changes", async () => {
    const { bill, reservation } = await seated("L2");
    await sendRound(bill.id, [[beer.serveId, 1]], waiter.cookie);
    const refused = await left(reservation.id);
    expect(refused.status).toBe(409);
    expect((await errorOf(refused)).details).toEqual({ reason: "bill_has_rounds" });
    expect((await db.bill.findUniqueOrThrow({ where: { id: bill.id } })).status).toBe("open");
    expect((await reservationRow(reservation.id)).status).toBe("seated");
    expect(await entriesOn("reservation.left", waiter.id, reservation.id)).toEqual([]);

    // A draft with a line on it is an order too.
    const { bill: drafted, reservation: other } = await seated("L3");
    await call("POST", `/api/v1/bills/${drafted.id}/draft/items`, waiter.cookie, {
      serveId: beer.serveId,
      quantity: 1,
    });
    expect((await errorOf(await left(other.id))).details).toEqual({ reason: "bill_has_rounds" });

    // Clear both for the day close: admin voids them.
    for (const id of [bill.id, drafted.id]) {
      const voided = await call("POST", `/api/v1/bills/${id}/void`, admin.cookie, {
        reason: "Test over",
      });
      expect(voided.status).toBe(200);
    }
    expect((await reservationRow(other.id)).status).toBe("completed");
  });

  it("needs lounge.reservation.seat, a seated reservation, and a replay with the key answers once", async () => {
    const table = await addTable(vip.id, "L4", admin.cookie);
    const reservation = await booked(table.id);
    expect((await left(reservation.id)).status).toBe(409);
    const { reservation: seatedOne } = await seated("L5");
    expect((await left(seatedOne.id, bartender.cookie)).status).toBe(403);

    const key = newId();
    const first = await left(seatedOne.id, frontDesk.cookie, key);
    const replay = await left(seatedOne.id, frontDesk.cookie, key);
    expect(first.status).toBe(200);
    expect(replay.status).toBe(200);
    expect(await entriesOn("reservation.left", frontDesk.id, seatedOne.id)).toHaveLength(1);
  });
});

describe("Lounge off", () => {
  it("refuses the routes with module-off, but a paid bill still completes its reservation", async () => {
    const { bill, reservation } = await seated("F1");
    const table = await addTable(vip.id, "F2", admin.cookie);
    const bookedOne = await booked(table.id);
    expect((await putFlag("lounge", { defaultValue: false }, admin.cookie)).status).toBe(200);
    try {
      const refused = await cancel(bookedOne.id);
      expect(refused.status).toBe(403);
      expect((await noShow(bookedOne.id)).status).toBe(403);
      expect((await left(reservation.id)).status).toBe(403);

      await serveRound(bill.id, [[beer.serveId, 1]], cookies);
      const [part] = (await viewOf(bill.id, waiter.cookie)).parts;
      await payCash(part!.id, waiter.cookie);
      expect((await reservationRow(reservation.id)).status).toBe("completed");
    } finally {
      const flag = await db.featureFlag.findUniqueOrThrow({ where: { key: "lounge" } });
      const on = await putFlag(
        "lounge",
        { defaultValue: true, version: flag.version },
        admin.cookie,
      );
      expect(on.status).toBe(200);
    }
    expect((await cancel(bookedOne.id)).status).toBe(200);
  });
});

describe("Day close", () => {
  it("closes once every bill is closed, the left-without-ordering ones included", async () => {
    const preview = await call("GET", "/api/v1/day/close", cashier.cookie);
    const { openBills, expectedCash } = await dataOf<DayClosePreview>(preview);
    expect(openBills).toEqual([]);
    const closed = await call("POST", "/api/v1/day/close", cashier.cookie, {
      countedCash: expectedCash,
    });
    expect(closed.status).toBe(201);
  });
});
