import {
  dashboardSchema,
  RECEIVED_METHODS,
  type DashboardView,
  type ReservationList,
  type RoomBoardView,
} from "@waldo/contracts";
import { allocate } from "@waldo/core/reporting";
import { createDb } from "@waldo/db";
import { newId } from "@waldo/shared";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { clock } from "@/server/clock";
import { db } from "@/server/db";
import { pay, serveRound, viewOf, type Cookies } from "./billing-helpers";
import { putFlag, signedInStaff } from "./helpers";
import { checkedInStay, roomType } from "./inn-folio-helpers";
import {
  approve,
  call,
  dataOf,
  errorOf,
  menuItem,
  openBill,
  openDay,
  openTab,
  sendRound,
} from "./service-helpers";
import { addSection, addTable, reserve } from "./venue-helpers";

/**
 * The dashboard (FEATURE-0702, tasks 2.1 to 2.4; reporting spec "Cashier
 * opens reports", "New payment", "After midnight", "Day closed", "Round
 * sent", "Inn switched off", "Needs you"; EPIC-07/D1, D4 to D6, D9) through
 * the mounted `/api` route, against a real database, with a fixed clock in
 * Addis Ababa (UTC+3). Bills are served and paid through the API; the
 * inn's and the lounge's rows, which other epics write, are written
 * straight to the database.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const at = (date: string, time: string) => new Date(`${date}T${time}:00+03:00`);
const fixClock = (date: string, time: string) =>
  vi.spyOn(clock, "now").mockReturnValue(at(date, time));

const admin = await signedInStaff("admin", "dash-boss@example.et");
const cashier = await signedInStaff("cashier", "dash-cashier@example.et");
const waiter = await signedInStaff("waiter", "dash-waiter@example.et");
const bartender = await signedInStaff("bartender", "dash-bar@example.et");
const cook = await signedInStaff("kitchen", "dash-kitchen@example.et");
const cookies: Cookies = {
  owner: waiter.cookie,
  cashier: cashier.cookie,
  bar: bartender.cookie,
  kitchen: cook.cookie,
};

const beer = await menuItem(admin.cookie, "Dashboard beer", "bar", 12_000);
const stew = await menuItem(admin.cookie, "Dashboard stew", "kitchen", 45_000);
const hall = await addSection("Dashboard hall", admin.cookie);
const t1 = await addTable(hall.id, "D1", admin.cookie);
const t2 = await addTable(hall.id, "D2", admin.cookie);
const t3 = await addTable(hall.id, "D3", admin.cookie);
const double = await roomType("Dashboard double", 50_000);

const get = (cookie: string) => call("GET", "/api/v1/reports/dashboard", cookie);

/** The dashboard as admin sees it, checked against its contract. */
async function dashboard(cookie = admin.cookie): Promise<DashboardView> {
  const response = await get(cookie);
  expect(response.status).toBe(200);
  return dashboardSchema.parse(await dataOf(response));
}

const cashOf = (view: DashboardView) =>
  view.money.received.methods.find((row) => row.method === "cash")!;

/** The bill's only part, paid in cash with `tip`. */
async function payInCash(billId: string, tip = 0) {
  const part = (await viewOf(billId, waiter.cookie)).parts[0]!;
  const response = await pay(part.id, { entry: "counter", method: "cash", tip }, waiter.cookie);
  expect(response.status).toBe(201);
}

const discount = (billId: string, amount: number) =>
  call("POST", `/api/v1/bills/${billId}/adjustments`, waiter.cookie, {
    kind: "discount_amount",
    amount,
    reason: "Regulars",
  });

describe("Before any business day", () => {
  it("has no day, and every figure is 0", async () => {
    fixClock("2026-12-13", "07:00");
    const view = await dashboard();
    expect(view.day).toBeNull();
    expect(view.money).toEqual({
      revenue: 0,
      foodAndDrink: 0,
      bar: 0,
      kitchen: 0,
      rooms: 0,
      tips: 0,
      expectedCash: 0,
      received: {
        methods: RECEIVED_METHODS.map((method) => ({ method, amount: 0, tips: 0, count: 0 })),
        overpayments: { amount: 0, tips: 0, count: 0 },
        chargedToRooms: { amount: 0, count: 0 },
      },
    });
    // The counts are of now: no bill, round, ticket or call; the tables are there.
    expect(view.floor).toEqual({
      openBills: 0,
      openTabs: 0,
      tablesOccupied: 0,
      tablesTotal: 3,
      roundsAwaiting: 0,
      openCalls: 0,
    });
    expect(view.needsYou).toEqual({ approvals: 0, reviews: 0 });
    expect(view.asOf).toBe(at("2026-12-13", "07:00").toISOString());
  });
});

describe("Cashier opens reports (D2)", () => {
  it("refuses the cashier and the waiter", async () => {
    for (const { cookie } of [cashier, waiter]) {
      const response = await get(cookie);
      expect(response.status).toBe(403);
      expect((await errorOf(response)).code).toBe("forbidden");
    }
  });
});

describe("The day's money (D4 to D6, D9)", () => {
  let dayId = "";
  let money: DashboardView["money"];

  it("shows the open day, with the room nights of its date", async () => {
    fixClock("2026-12-13", "18:00");
    dayId = (await openDay(cashier.cookie, 200_000)).id;
    await checkedInStay({
      typeId: double.id,
      typeName: double.name,
      rate: 50_000,
      guest: "Abebe Kebede",
      deskId: cashier.id,
      nights: ["2026-12-12", "2026-12-13"],
      checkOutDate: "2026-12-14",
    });
    const view = await dashboard();
    expect(view.day).toMatchObject({
      id: dayId,
      businessDate: "2026-12-13",
      status: "open",
      openedAt: at("2026-12-13", "18:00").toISOString(),
      closedAt: null,
    });
    // The 13 December night only: the 12th is another date.
    expect(view.money).toMatchObject({ revenue: 50_000, rooms: 50_000, foodAndDrink: 0 });
    expect(view.money.expectedCash).toBe(200_000);
  });

  it("New payment: a 690 ETB payment raises revenue by 690 ETB", async () => {
    fixClock("2026-12-13", "20:00");
    const bill = await openBill(t1.id, waiter.cookie);
    await serveRound(
      bill.id,
      [
        [beer.serveId, 2],
        [stew.serveId, 1],
      ],
      cookies,
    );
    const before = await dashboard();
    await payInCash(bill.id, 5_000);

    const after = await dashboard();
    expect(after.money.revenue - before.money.revenue).toBe(69_000);
    expect(after.money).toMatchObject({
      foodAndDrink: 69_000,
      bar: 24_000,
      kitchen: 45_000,
      tips: 5_000,
      expectedCash: 200_000 + 69_000 + 5_000,
    });
    expect(cashOf(after)).toEqual({ method: "cash", amount: 69_000, tips: 5_000, count: 1 });
  });

  it("After midnight: a 500 ETB bill paid at 01:00 counts on the day opened on 13 December", async () => {
    fixClock("2026-12-14", "01:00");
    const bill = await openBill(t2.id, waiter.cookie);
    await serveRound(
      bill.id,
      [
        [beer.serveId, 1],
        [stew.serveId, 1],
      ],
      cookies,
    );
    // A bill discount falls on bar and kitchen alike (D5): 570 less 70 is 500 ETB.
    expect((await discount(bill.id, 7_000)).status).toBe(201);
    await payInCash(bill.id);

    const view = await dashboard();
    expect(view.day).toMatchObject({ businessDate: "2026-12-13", status: "open" });
    expect(view.money.foodAndDrink).toBe(69_000 + 50_000);
    expect(view.money.revenue).toBe(69_000 + 50_000 + 50_000);
    const [barShare, kitchenShare] = allocate(50_000, [
      { id: "a", net: 12_000 },
      { id: "b", net: 45_000 },
    ]);
    expect(view.money.bar).toBe(24_000 + barShare!.amount);
    expect(view.money.kitchen).toBe(45_000 + kitchenShare!.amount);
    expect(view.money.bar + view.money.kitchen).toBe(view.money.foodAndDrink);
  });

  it("counts a folio's cash in expected cash and received, not in revenue", async () => {
    const before = await dashboard();
    const folio = await db.folio.findFirstOrThrow();
    await db.payment.create({
      data: {
        folioId: folio.id,
        method: "cash",
        entry: "counter",
        amount: 20_000,
        takenById: cashier.id,
        businessDayId: dayId,
      },
    });
    const view = await dashboard();
    expect(view.money.revenue).toBe(before.money.revenue);
    expect(view.money.expectedCash).toBe(before.money.expectedCash + 20_000);
    expect(cashOf(view)).toEqual({ method: "cash", amount: 139_000, tips: 5_000, count: 3 });
    money = view.money;
  });

  it("Day closed: shows the closed day's figures, marked closed with its close time", async () => {
    fixClock("2026-12-14", "02:00");
    expect(money.expectedCash).toBe(344_000);
    const closed = await call("POST", "/api/v1/day/close", cashier.cookie, {
      countedCash: 343_000,
      note: "10 ETB short",
    });
    expect(closed.status).toBe(201);

    fixClock("2026-12-14", "09:00");
    const view = await dashboard();
    expect(view.day).toMatchObject({
      id: dayId,
      businessDate: "2026-12-13",
      status: "closed",
      closedAt: at("2026-12-14", "02:00").toISOString(),
    });
    // The stored expected cash, and the money as it stood.
    expect(view.money).toEqual(money);
    expect(view.floor).toMatchObject({ openBills: 0, openTabs: 0, roundsAwaiting: 0 });
  });
});

describe("The floor and the stations now (D6)", () => {
  let roundId = "";
  let billId = "";

  it("shows the next day once it opens, with nothing of the last one's money", async () => {
    fixClock("2026-12-14", "18:00");
    await openDay(cashier.cookie, 100_000);
    const view = await dashboard();
    expect(view.day).toMatchObject({ businessDate: "2026-12-14", status: "open" });
    expect(view.money).toMatchObject({ revenue: 0, foodAndDrink: 0, expectedCash: 100_000 });
  });

  it("Round sent: rounds awaiting the cashier rise by one", async () => {
    fixClock("2026-12-14", "18:45");
    const before = await dashboard();
    billId = (await openBill(t3.id, waiter.cookie)).id;
    roundId = await sendRound(
      billId,
      [
        [beer.serveId, 1],
        [stew.serveId, 1],
      ],
      waiter.cookie,
    );
    await openTab("Hana", waiter.cookie);

    const after = await dashboard();
    expect(after.floor.roundsAwaiting).toBe(before.floor.roundsAwaiting + 1);
    expect(after.floor).toEqual({
      openBills: 1,
      openTabs: 1,
      tablesOccupied: 1,
      tablesTotal: 3,
      roundsAwaiting: 1,
      openCalls: 0,
    });
  });

  it("counts tickets waiting, late after `lateTicketMinutes`, and ready, per station", async () => {
    await approve(roundId, cashier.cookie);
    await db.ticket.updateMany({
      where: { roundId },
      data: { approvedAt: at("2026-12-14", "18:50") },
    });

    fixClock("2026-12-14", "19:04");
    let view = await dashboard();
    expect(view.floor.roundsAwaiting).toBe(0);
    expect(view.stations).toEqual({
      bar: { waiting: 1, late: 0, ready: 0 },
      kitchen: { waiting: 1, late: 0, ready: 0 },
    });

    // 15 minutes is the column default: at 16 minutes both are late.
    fixClock("2026-12-14", "19:06");
    view = await dashboard();
    expect(view.stations.bar).toEqual({ waiting: 1, late: 1, ready: 0 });

    const kitchenTicket = await db.ticket.findFirstOrThrow({
      where: { roundId, station: "kitchen" },
    });
    expect(
      (await call("POST", `/api/v1/tickets/${kitchenTicket.id}/ready`, cook.cookie)).status,
    ).toBe(200);
    view = await dashboard();
    expect(view.stations).toEqual({
      bar: { waiting: 1, late: 1, ready: 0 },
      kitchen: { waiting: 0, late: 0, ready: 1 },
    });
  });

  it("counts open customer calls", async () => {
    await db.tableCall.create({ data: { tableId: t3.id } });
    expect((await dashboard()).floor.openCalls).toBe(1);
  });

  it("Needs you: one adjustment to approve and one payment to review", async () => {
    expect((await dashboard()).needsYou).toEqual({ approvals: 0, reviews: 0 });
    // Over the 200 ETB limit, so it waits for admin.
    expect((await discount(billId, 30_000)).status).toBe(201);
    const other = await openBill(t1.id, waiter.cookie);
    await serveRound(other.id, [[beer.serveId, 1]], cookies);
    const part = (await viewOf(other.id, waiter.cookie)).parts[0]!;
    const manual = await pay(
      part.id,
      {
        entry: "manual",
        method: "telebirr",
        reference: "TB-DASH-1",
        reason: "The push did not reach the guest",
      },
      waiter.cookie,
    );
    expect(manual.status).toBe(201);

    expect((await dashboard()).needsYou).toEqual({ approvals: 1, reviews: 1 });
  });
});

describe("The inn and the lounge (D6)", () => {
  it("counts rooms, arrivals and departures as the room board's chips do", async () => {
    // Due out today, and in house over the 14th's night.
    await checkedInStay({
      typeId: double.id,
      typeName: double.name,
      rate: 50_000,
      guest: "Sara Tesfaye",
      deskId: cashier.id,
      nights: ["2026-12-13", "2026-12-14"],
      checkOutDate: "2026-12-15",
    });
    const guest = await db.guest.create({
      data: { fullName: "Yonas Alemu", surname: "Alemu", phone: "0911000001" },
    });
    for (const checkInDate of ["2026-12-14", "2026-12-16"]) {
      await db.booking.create({
        data: {
          guestId: guest.id,
          roomTypeId: double.id,
          guests: 1,
          checkInDate: new Date(`${checkInDate}T00:00:00Z`),
          checkOutDate: new Date("2026-12-18T00:00:00Z"),
          createdById: cashier.id,
        },
      });
    }
    await db.room.create({
      data: {
        number: "190",
        floor: 1,
        roomTypeId: double.id,
        status: "out_of_order",
        outOfOrderNote: "Leaking pipe",
      },
    });

    // Before and after the 11:00 check-out time (EPIC-06/D3).
    for (const [time, overdue] of [
      ["09:00", 0],
      ["19:10", 1],
    ] as const) {
      fixClock("2026-12-14", time);
      const { inn } = await dashboard();
      const board = await dataOf<RoomBoardView>(
        await call("GET", "/api/v1/inn/board", admin.cookie),
      );
      expect(inn).toEqual({
        roomsOccupied: 2,
        roomsTotal: 3,
        outOfOrder: 1,
        arrivals: board.counts.arrivals,
        departures: board.counts.dueOut,
        overdue: board.departures.filter((booking) => booking.overdue).length,
      });
      expect(inn).toMatchObject({ arrivals: 1, departures: 1, overdue });
    }
  });

  it("counts the lounge's Today list by its own rule", async () => {
    fixClock("2026-12-14", "19:10");
    const today = (time: string, hours = 2) => ({
      startsAt: at("2026-12-14", time),
      endsAt: new Date(at("2026-12-14", time).getTime() + hours * 3_600_000),
    });
    const lounge = await addSection("Dashboard lounge", admin.cookie);
    const table = async (label: string) => (await addTable(lounge.id, label, admin.cookie)).id;
    // One table each: live reservations may not overlap on a table.
    await reserve(await table("L1"), admin.id, { ...today("12:00"), status: "completed" });
    await reserve(await table("L2"), admin.id, { ...today("18:30"), status: "seated" });
    await reserve(await table("L3"), admin.id, { ...today("20:00") });
    // Late: booked, 70 minutes past its start.
    await reserve(await table("L4"), admin.id, { ...today("18:00") });
    await reserve(await table("L5"), admin.id, { ...today("21:00"), status: "cancelled" });
    // Tomorrow's is not today's.
    await reserve(await table("L6"), admin.id, {
      startsAt: at("2026-12-15", "19:00"),
      endsAt: at("2026-12-15", "21:00"),
    });

    const view = await dashboard();
    const list = await dataOf<ReservationList>(
      await call("GET", "/api/v1/reservations?view=today", admin.cookie),
    );
    const of = (status: string) => list.reservations.filter((row) => row.status === status);
    expect(view.lounge).toEqual({
      booked: of("booked").length,
      late: of("booked").filter((row) => row.late).length,
      seated: of("seated").length,
      completed: of("completed").length,
    });
    expect(view.lounge).toEqual({ booked: 2, late: 1, seated: 1, completed: 1 });
  });

  it("Inn switched off: no inn part, and revenue still counts the room nights", async () => {
    const on = await dashboard();
    expect(on.money.rooms).toBe(50_000);
    expect((await putFlag("inn", { defaultValue: false }, admin.cookie)).status).toBe(200);
    try {
      const off = await dashboard();
      expect(off.inn).toBeNull();
      expect(off.lounge).not.toBeNull();
      expect(off.money).toEqual(on.money);
    } finally {
      expect((await putFlag("inn", { defaultValue: true, version: 0 }, admin.cookie)).status).toBe(
        200,
      );
    }
    expect((await dashboard()).inn).not.toBeNull();
  });
});

describe("One snapshot (D1)", () => {
  // A client of its own: the app's pool has two connections in tests, both
  // the request's.
  const other = createDb({ url: process.env.DATABASE_URL!, poolMax: 4 });
  afterAll(() => other.$disconnect());

  /** Waits until a statement on `"VenueSettings"` is waiting for a lock. */
  async function blockedOnSettings() {
    for (let tries = 0; tries < 100; tries += 1) {
      const [row] = await other.$queryRaw<{ n: number }[]>`
        SELECT COUNT(*)::int AS n FROM pg_stat_activity
        WHERE wait_event_type = 'Lock' AND query LIKE '%VenueSettings%' AND pid <> pg_backend_pid()`;
      if (row && row.n > 0) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error("The dashboard never reached the locked table");
  }

  /** A paid tab with a cash payment, committed on its own. */
  async function committedPayment(amount: number) {
    const day = await other.businessDay.findFirstOrThrow({ where: { status: "open" } });
    const billId = newId();
    const partId = newId();
    await other.$transaction([
      other.bill.create({
        data: {
          id: billId,
          kind: "tab",
          tabName: "Snapshot",
          status: "paid",
          ownerId: waiter.id,
          businessDayId: day.id,
          closedAt: new Date(),
        },
      }),
      other.billPart.create({
        data: {
          id: partId,
          billId,
          index: 1,
          mode: "whole",
          amountDue: amount,
          status: "paid",
          paidAt: new Date(),
        },
      }),
      other.payment.create({
        data: {
          billPartId: partId,
          method: "cash",
          entry: "counter",
          amount,
          takenById: cashier.id,
          businessDayId: day.id,
        },
      }),
    ]);
  }

  it("reads every part in one snapshot: a payment committed during the read changes none of it", async () => {
    const before = await dashboard();
    let answer: Promise<Response> | undefined;
    // The answer's first read is the venue's settings: its snapshot is taken
    // as that statement starts, before it waits for the lock. A payment
    // committed while it waits is in none of the reads after it.
    await other.$transaction(
      async (tx) => {
        await tx.$executeRaw`LOCK TABLE "VenueSettings" IN ACCESS EXCLUSIVE MODE`;
        answer = get(admin.cookie);
        await blockedOnSettings();
        await committedPayment(30_000);
      },
      { timeout: 20_000 },
    );
    const response = await answer!;
    expect(response.status).toBe(200);
    const during = dashboardSchema.parse(await dataOf(response));
    expect(during.money).toEqual(before.money);

    const after = await dashboard();
    expect(after.money.foodAndDrink).toBe(before.money.foodAndDrink + 30_000);
    expect(cashOf(after).count).toBe(cashOf(before).count + 1);
  }, 30_000);
});
