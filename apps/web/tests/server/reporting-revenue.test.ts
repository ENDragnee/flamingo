import type { RevenueReport } from "@waldo/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { createStaff, signedInStaff } from "./helpers";
import { checkedInStay, roomType } from "./inn-folio-helpers";
import {
  at,
  bill,
  closeDayAt,
  menuItem,
  openDayOn,
  overpayment,
  reverseLine,
  type Item,
} from "./reporting-revenue-helpers";
import { call, dataOf, errorOf } from "./service-helpers";

/**
 * The revenue report and its export (FEATURE-0703 tasks 3.1 to 3.5;
 * EPIC-07/D4, D5, D8, D9, D14; reporting spec "Revenue reports", "Revenue
 * rules", "Report dates", "Exports"), through the mounted API.
 *
 * - 13 December 2024, closed: Hana's two card bills on a Lounge table (one
 *   with a 10% bill discount, paid at 01:00 on the 14th; one with a tip),
 *   the bartender's tabs (a bill discount that leaves santim over, an
 *   overpaid one, three room charges: kept, written off, moved), a voided
 *   bill, and Sara's bill on a section removed since.
 * - 14 December 2024, closed: a tab and the folio payment that settles the
 *   kept room charge.
 * - Today, opened and closed through the API, for `DayMethodTotal`.
 * - 15 December 2024, still open.
 * - Nights: one guest the 12th and the 13th; another the 13th, reversed.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "revenue-boss@example.et");
const hana = await createStaff("waiter", "hana@example.et");
const sara = await createStaff("waiter", "sara@example.et");
const dawit = await createStaff("bartender", "dawit@example.et");

const items = {} as Record<"beer" | "wine" | "draft" | "tibs" | "shiro", Item>;
let todayDate = "";
let todayDayId = "";

beforeAll(async () => {
  items.beer = await menuItem("Beer", "bar", 30_000);
  items.wine = await menuItem("Wine", "bar", 110_000);
  items.draft = await menuItem("Draft", "bar", 10_000);
  items.tibs = await menuItem("Tibs", "kitchen", 40_000);
  items.shiro = await menuItem("Shiro", "kitchen", 10_000);
  const { beer, wine, draft, tibs, shiro } = items;

  const lounge = await db.section.create({ data: { name: "Lounge", sortOrder: 1 } });
  const terrace = await db.section.create({ data: { name: "Terrace", sortOrder: 2 } });
  const table = (label: string, sectionId: string) =>
    db.diningTable.create({ data: { label, sectionId, seats: 4, qrCode: `qr-${label}` } });
  const l1 = await table("L1", lounge.id);
  const t1 = await table("T1", terrace.id);

  const type = await roomType("Revenue Double", 240_000);
  const stay = (guest: string, nights: string[]) =>
    checkedInStay({
      typeId: type.id,
      typeName: type.name,
      rate: 240_000,
      guest,
      deskId: admin.id,
      nights,
      checkOutDate: "2024-12-14",
    });
  const abebe = await stay("Abebe Kebede", ["2024-12-12", "2024-12-13"]);
  const yonas = await stay("Yonas Alemu", ["2024-12-13"]);
  const reversedNight = await db.folioLine.findFirstOrThrow({
    where: { folioId: yonas.folio.id, kind: "night" },
  });
  await reverseLine(yonas.folio.id, reversedNight, admin.id, null);

  // ── 13 December ──
  const day13 = await openDayOn("2024-12-13", at("2024-12-13", "08:00"), admin.id);
  const on13 = { dayId: day13.id };
  // 600 ETB of drinks and 400 ETB of food, 10% off, paid 900 ETB after midnight.
  await bill({
    ...on13,
    ownerId: hana.id,
    tableId: l1.id,
    lines: [{ item: beer, quantity: 2 }, { item: tibs }],
    billDiscount: 10_000,
    payments: [{ method: "card", amount: 90_000, at: at("2024-12-14", "01:00") }],
  });
  // 1,100 ETB with a 100 ETB tip.
  await bill({
    ...on13,
    ownerId: hana.id,
    tableId: l1.id,
    lines: [{ item: wine }],
    payments: [{ method: "card", amount: 110_000, tip: 10_000 }],
  });
  // Two 100 ETB drinks and a 100 ETB dish, 100 ETB off, paid 200 ETB.
  await bill({
    ...on13,
    ownerId: dawit.id,
    tabName: "Regulars",
    lines: [{ item: draft }, { item: draft }, { item: shiro }],
    billDiscount: 10_000,
    payments: [{ method: "cash", amount: 20_000 }],
  });
  // Paid in cash, then a Telebirr confirmation arrives for it too. The
  // lines are the newest of Draft, under its new name.
  const overpaid = await bill({
    ...on13,
    ownerId: dawit.id,
    tabName: "Late",
    lines: [
      { item: draft, itemName: "Draft lager", id: "ffffffff-ffff-7fff-bfff-000000000001" },
      { item: draft, itemName: "Draft lager", id: "ffffffff-ffff-7fff-bfff-000000000002" },
    ],
    payments: [{ method: "cash", amount: 20_000 }],
  });
  await overpayment(overpaid.payments[0]!.part.id, day13.id, 20_000, dawit.id);
  // Charged to Abebe's room with a tip; settled by the folio on the 14th.
  await bill({
    ...on13,
    ownerId: dawit.id,
    tabName: "Room 101",
    lines: [{ item: tibs, unitPrice: 90_000 }],
    payments: [{ method: "room", amount: 90_000, tip: 5_000, folioId: abebe.folio.id }],
  });
  // Charged, then reversed with no new room: written off.
  const writtenOff = await bill({
    ...on13,
    ownerId: dawit.id,
    tabName: "Wrong room",
    lines: [{ item: beer, quantity: 2 }],
    payments: [{ method: "room", amount: 60_000, tip: 3_000, folioId: abebe.folio.id }],
  });
  await reverseLine(abebe.folio.id, writtenOff.payments[0]!.roomLine!, admin.id, day13.id);
  // Charged to the wrong room, then moved to Yonas's.
  const moved = await bill({
    ...on13,
    ownerId: dawit.id,
    tabName: "Moved",
    lines: [{ item: wine, unitPrice: 30_000 }],
    payments: [{ method: "room", amount: 30_000, folioId: abebe.folio.id }],
  });
  const movedPayment = moved.payments[0]!;
  await reverseLine(abebe.folio.id, movedPayment.roomLine!, admin.id, day13.id);
  await db.folioLine.create({
    data: {
      folioId: yonas.folio.id,
      kind: "room_charge",
      paymentId: movedPayment.payment.id,
      amount: 30_000,
      description: "Bar bill, moved",
      postedById: admin.id,
      businessDayId: day13.id,
    },
  });
  // 800 ETB of served food, voided.
  await bill({
    ...on13,
    ownerId: hana.id,
    tabName: "Voided",
    status: "voided",
    lines: [{ item: tibs, quantity: 2 }],
    payments: [],
  });
  // Sara's bill on the Terrace, which is removed later, as is she.
  await bill({
    ...on13,
    ownerId: sara.id,
    tableId: t1.id,
    lines: [{ item: beer }],
    payments: [{ method: "cash", amount: 30_000 }],
  });
  await db.section.update({ where: { id: terrace.id }, data: { removedAt: new Date() } });
  await db.user.update({ where: { id: sara.id }, data: { banned: true } });
  await closeDayAt(day13.id, at("2024-12-14", "02:00"), admin.id);

  // ── 14 December ──
  const day14 = await openDayOn("2024-12-14", at("2024-12-14", "08:00"), admin.id);
  await bill({
    dayId: day14.id,
    ownerId: dawit.id,
    tabName: "Morning",
    lines: [{ item: draft }],
    payments: [{ method: "cash", amount: 10_000 }],
  });
  await db.payment.create({
    data: {
      folioId: abebe.folio.id,
      method: "cash",
      entry: "counter",
      amount: 90_000,
      takenById: admin.id,
      businessDayId: day14.id,
    },
  });
  await closeDayAt(day14.id, at("2024-12-14", "23:00"), admin.id);

  // ── Today, through the API, closed with its method totals ──
  const opened = await call("POST", "/api/v1/day", admin.cookie, { openingFloat: 0 });
  if (opened.status !== 201) throw new Error(`The day did not open: ${opened.status}`);
  const today = await dataOf<{ id: string; businessDate: string }>(opened);
  todayDayId = today.id;
  todayDate = today.businessDate;
  const onToday = { dayId: today.id, ownerId: dawit.id };
  await bill({
    ...onToday,
    tabName: "Cash",
    lines: [{ item: draft, quantity: 2 }],
    payments: [{ method: "cash", amount: 15_000, tip: 1_000 }],
  });
  await bill({
    ...onToday,
    tabName: "Card",
    lines: [{ item: beer }],
    payments: [{ method: "card", amount: 25_000, tip: 2_000 }],
  });
  const telebirr = await bill({
    ...onToday,
    tabName: "Telebirr",
    lines: [{ item: shiro, quantity: 2 }],
    payments: [{ method: "telebirr", amount: 12_000 }],
  });
  await overpayment(telebirr.payments[0]!.part.id, today.id, 5_000, dawit.id);
  const charged = await bill({
    ...onToday,
    tabName: "Room charge",
    lines: [{ item: draft }],
    payments: [{ method: "room", amount: 8_000, folioId: abebe.folio.id }],
  });
  await reverseLine(abebe.folio.id, charged.payments[0]!.roomLine!, admin.id, today.id);
  await db.payment.create({
    data: {
      folioId: abebe.folio.id,
      method: "cash",
      entry: "counter",
      amount: 7_000,
      takenById: admin.id,
      businessDayId: today.id,
    },
  });
  const closed = await call("POST", "/api/v1/day/close", admin.cookie, {
    countedCash: 0,
    note: "Counted at the bank",
  });
  if (closed.status !== 201) throw new Error(`The day did not close: ${closed.status}`);

  // ── 15 December, still open ──
  await openDayOn("2024-12-15", at("2024-12-15", "08:00"), admin.id);
});

const report = async (from: string, to = from): Promise<RevenueReport> => {
  const response = await call("GET", `/api/v1/reports/revenue?from=${from}&to=${to}`, admin.cookie);
  expect(response.status).toBe(200);
  return dataOf<RevenueReport>(response);
};

const roleName = async (key: string) => (await db.role.findUniqueOrThrow({ where: { key } })).name;

describe("food-and-drink revenue and the station split (task 3.1)", () => {
  it("Station split: bar and kitchen add up to food and drink; tips, overpayments, voided bills and written-off charges are not revenue", async () => {
    const revenue = await report("2024-12-13");
    // 900 + 1,100 + 200 + 200 (overpaid once) + 900 (room) + 300 (moved) + 300 (Terrace).
    expect(revenue.foodAndDrink).toEqual({ total: 390_000, bar: 257_334, kitchen: 132_666 });
    expect(revenue.foodAndDrink.bar + revenue.foodAndDrink.kitchen).toBe(
      revenue.foodAndDrink.total,
    );
    expect(revenue.revenue).toBe(390_000 + 240_000);
  });

  it("Station split with a bill discount, and Santim left over", async () => {
    // Hana's 1,000 ETB bill, 10% off: the bar 540 ETB, the kitchen 360 ETB; the
    // Regulars' 200 ETB: the bar 133.34 ETB, the kitchen 66.66 ETB. The
    // kitchen of the 13th is those two and the 900 ETB room charge.
    const revenue = await report("2024-12-13");
    expect(revenue.foodAndDrink.kitchen).toBe(36_000 + 6_666 + 90_000);
    expect(revenue.foodAndDrink.bar).toBe(54_000 + 110_000 + 13_334 + 20_000 + 30_000 + 30_000);
  });

  it("Payment after midnight: counted on the day that was open, not on the next date", async () => {
    const fourteenth = await report("2024-12-14");
    expect(fourteenth.foodAndDrink).toEqual({ total: 10_000, bar: 10_000, kitchen: 0 });
  });

  it("Room charge then folio payment: counted once, on the day it was charged", async () => {
    const both = await report("2024-12-13", "2024-12-14");
    expect(both.foodAndDrink.total).toBe(390_000 + 10_000);
    expect(both.received.chargedToRooms).toEqual({ amount: 120_000, count: 2 });
  });
});

describe("by owner, by section, by day, the period before and the best sellers (task 3.2)", () => {
  it("Section and owner, and Tab with no table", async () => {
    const revenue = await report("2024-12-13");
    expect(revenue.byOwner).toEqual([
      {
        owner: {
          id: hana.id,
          name: "hana",
          role: { key: "waiter", name: await roleName("waiter") },
          deactivated: false,
        },
        amount: 200_000,
      },
      {
        owner: {
          id: dawit.id,
          name: "dawit",
          role: { key: "bartender", name: await roleName("bartender") },
          deactivated: false,
        },
        amount: 160_000,
      },
      {
        owner: {
          id: sara.id,
          name: "sara",
          role: { key: "waiter", name: await roleName("waiter") },
          deactivated: true,
        },
        amount: 30_000,
      },
    ]);
    expect(revenue.bySection).toEqual([
      { id: expect.any(String), name: "Lounge", removed: false, amount: 200_000 },
      { id: null, name: "Tabs", removed: false, amount: 160_000 },
      { id: expect.any(String), name: "Terrace", removed: true, amount: 30_000 },
    ]);
  });

  it("has every date of the range in byDay, zero-filled", async () => {
    const revenue = await report("2024-12-12", "2024-12-15");
    expect(revenue.byDay).toEqual([
      { date: "2024-12-12", bar: 0, kitchen: 0, rooms: 240_000 },
      { date: "2024-12-13", bar: 257_334, kitchen: 132_666, rooms: 240_000 },
      { date: "2024-12-14", bar: 10_000, kitchen: 0, rooms: 0 },
      { date: "2024-12-15", bar: 0, kitchen: 0, rooms: 0 },
    ]);
  });

  it("gives the same-length range just before, with its revenue", async () => {
    expect((await report("2024-12-13")).previous).toEqual({
      from: "2024-12-12",
      to: "2024-12-12",
      revenue: 240_000,
    });
    expect((await report("2024-12-14", "2024-12-15")).previous).toEqual({
      from: "2024-12-12",
      to: "2024-12-13",
      revenue: 240_000 + 390_000 + 240_000,
    });
  });

  it("lists the best sellers by units, with their share, under the newest name", async () => {
    const revenue = await report("2024-12-13");
    expect(revenue.bestSellers).toEqual([
      { menuItemId: items.draft.id, name: "Draft lager", units: 4, amount: 13_334 + 20_000 },
      { menuItemId: items.beer.id, name: "Beer", units: 3, amount: 54_000 + 30_000 },
      { menuItemId: items.wine.id, name: "Wine", units: 2, amount: 110_000 + 30_000 },
      { menuItemId: items.tibs.id, name: "Tibs", units: 2, amount: 36_000 + 90_000 },
      { menuItemId: items.shiro.id, name: "Shiro", units: 1, amount: 6_666 },
    ]);
  });
});

describe("room nights (task 3.3)", () => {
  it("Room nights: 12 to 13 December is 4,800 ETB for 2 nights at 2,400 ETB", async () => {
    expect((await report("2024-12-12", "2024-12-13")).rooms).toEqual({
      revenue: 480_000,
      nights: 2,
      averageRate: 240_000,
    });
  });

  it("Room night dates and Reversed night: the 13th counts one night", async () => {
    expect((await report("2024-12-13")).rooms).toEqual({
      revenue: 240_000,
      nights: 1,
      averageRate: 240_000,
    });
    expect((await report("2024-12-14")).rooms).toEqual({ revenue: 0, nights: 0, averageRate: 0 });
  });

  it("Room charge reversed loses its amount and tip; Room charge moved counts once", async () => {
    const revenue = await report("2024-12-13");
    // The kept 900 ETB and the moved 300 ETB; not the written-off 600 ETB.
    expect(revenue.received.chargedToRooms).toEqual({ amount: 120_000, count: 2 });
    expect(revenue.bySection.find((section) => section.id === null)?.amount).toBe(160_000);
  });
});

describe("money received (task 3.4)", () => {
  it("Money received by method: room charges and overpayments apart, folio payments in", async () => {
    const thirteenth = await report("2024-12-13");
    expect(thirteenth.received).toEqual({
      methods: [
        { method: "cash", amount: 70_000, tips: 0, count: 3 },
        { method: "card", amount: 200_000, tips: 10_000, count: 2 },
        { method: "telebirr", amount: 0, tips: 0, count: 0 },
        { method: "cbe_birr", amount: 0, tips: 0, count: 0 },
        { method: "mpesa", amount: 0, tips: 0, count: 0 },
      ],
      overpayments: { amount: 20_000, tips: 0, count: 1 },
      chargedToRooms: { amount: 120_000, count: 2 },
    });
    // The folio's 900 ETB is money received on the 14th, not revenue.
    const fourteenth = await report("2024-12-14");
    expect(fourteenth.received.methods[0]).toEqual({
      method: "cash",
      amount: 100_000,
      tips: 0,
      count: 2,
    });
    expect(fourteenth.revenue).toBe(10_000);
  });

  it("a closed day's money received plus its room payments equals its DayMethodTotal rows", async () => {
    const revenue = await report(todayDate);
    const roomPayments = await db.payment.findMany({
      where: { businessDayId: todayDayId, method: "room", isOverpayment: false },
      select: { amount: true, tip: true },
    });
    const fromReport = [
      ...revenue.received.methods.filter((row) => row.count > 0),
      {
        method: "room",
        amount: roomPayments.reduce((sum, row) => sum + row.amount, 0),
        tips: roomPayments.reduce((sum, row) => sum + row.tip, 0),
        count: roomPayments.length,
      },
    ];
    const totals = await db.dayMethodTotal.findMany({
      where: { businessDayId: todayDayId },
      select: { method: true, amount: true, tips: true, count: true },
    });
    const byMethod = (rows: { method: string }[]) =>
      [...rows].sort((a, b) => (a.method < b.method ? -1 : 1));
    expect(byMethod(fromReport)).toEqual(byMethod(totals));
    // The written-off room charge is in the totals, but it is not charged to rooms.
    expect(revenue.received.chargedToRooms).toEqual({ amount: 0, count: 0 });
    expect(revenue.received.overpayments).toEqual({ amount: 5_000, tips: 0, count: 1 });
  });
});

describe("GET /reports/revenue and its export (task 3.5)", () => {
  it("Open day in the range: says the figures can still change", async () => {
    expect((await report("2024-12-13", "2024-12-14")).includesOpenDay).toBe(false);
    expect((await report("2024-12-13", "2024-12-15")).includesOpenDay).toBe(true);
  });

  it("Range too long, and Dates the wrong way round", async () => {
    const long = await call(
      "GET",
      "/api/v1/reports/revenue?from=2026-01-01&to=2027-01-31",
      admin.cookie,
    );
    expect(long.status).toBe(422);
    expect(JSON.stringify(await errorOf(long))).toContain("Choose at most 366 days");
    const backwards = await call(
      "GET",
      "/api/v1/reports/revenue?from=2026-12-10&to=2026-12-03",
      admin.cookie,
    );
    expect(backwards.status).toBe(422);
    expect(JSON.stringify(await errorOf(backwards))).toContain(
      "The end date is before the start date",
    );
  });

  it("Export revenue: one row per date, money with a dot and two decimals, adding up to the report", async () => {
    const response = await call(
      "GET",
      "/api/v1/reports/revenue/export?from=2024-12-13&to=2024-12-14",
      admin.cookie,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="flamingo-revenue-2024-12-13-to-2024-12-14.csv"',
    );
    const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(await response.arrayBuffer());
    expect(text.startsWith("\uFEFF")).toBe(true);
    expect(text.slice(1).split("\r\n")).toEqual([
      "Date,Bar,Kitchen,Food and drink,Room nights,Revenue,Tips,Cash,Card,Telebirr,CBE Birr,M-Pesa,Charged to rooms",
      "2024-12-13,2573.34,1326.66,3900.00,2400.00,6300.00,150.00,700.00,2000.00,0.00,0.00,0.00,1200.00",
      "2024-12-14,100.00,0.00,100.00,0.00,100.00,0.00,1000.00,0.00,0.00,0.00,0.00,0.00",
      "",
    ]);
  });

  it("Export is recorded: report.exported with admin, the report, the dates and the rows", async () => {
    const entries = await db.auditEntry.findMany({
      where: { action: "report.exported", actorId: admin.id },
    });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      entityType: "report",
      entityId: "revenue",
      category: "security",
      after: { from: "2024-12-13", to: "2024-12-14", rows: 2 },
    });
  });
});
