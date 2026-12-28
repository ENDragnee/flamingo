import type { ExceptionsReport, RevenueReport, TipsReport } from "@waldo/contracts";
import { hashPassword } from "@waldo/auth/server";
import { newId } from "@waldo/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { seedDemoData } from "../../scripts/demo-data";
import { demoHistory, HISTORY_DAYS } from "../../scripts/demo-history";
import { seedDemoInn } from "../../scripts/demo-inn";
import { seedDemoLounge } from "../../scripts/demo-lounge";
import { seedDemoPayments } from "../../scripts/demo-payments";
import { seedDemoService } from "../../scripts/demo-service";
import { get, signedInStaff } from "./helpers";
import { dataOf } from "./service-helpers";

/**
 * The reports over the demo history (FEATURE-0711 task 11.2; EPIC-07/D4,
 * D5, D8 to D11, D18): the revenue, tips and exceptions reports of its 28
 * closed days add up with each other and with the days' `DayMethodTotal`
 * rows, which `closeDay` froze from the payments.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const NOW = new Date("2026-12-26T19:30:00.000Z");
const DAY = 86_400_000;
const dateBefore = (days: number) =>
  new Date(Date.parse(NOW.toISOString().slice(0, 10)) - days * DAY).toISOString().slice(0, 10);
const RANGE = `from=${dateBefore(HISTORY_DAYS)}&to=${dateBefore(1)}`;

// The demo admin approves the large discounts and reviews the payments.
const admin = await signedInStaff("admin", "history-reports@example.et");
const report = async <T>(name: string) =>
  dataOf<T>(await get(`/api/v1/reports/${name}?${RANGE}`, admin.cookie));

const totals = {
  amount: 0,
  tips: 0,
  byMethod: new Map<string, { amount: number; tips: number }>(),
};
let revenue: RevenueReport;
let tips: TipsReport;
let exceptions: ExceptionsReport;

beforeAll(async () => {
  await seedDemoData(db);
  await seedDemoService(db, {
    hashPassword,
    generateId: newId,
    now: NOW,
    beforeDay: demoHistory({ generateId: newId }),
  });
  await seedDemoPayments(db, { generateId: newId, now: NOW });
  await seedDemoLounge(db, { now: NOW });
  await seedDemoInn(db, { now: NOW });
  const rows = await db.dayMethodTotal.findMany({ where: { businessDay: { status: "closed" } } });
  for (const row of rows) {
    totals.amount += row.amount;
    totals.tips += row.tips;
    const method = totals.byMethod.get(row.method) ?? { amount: 0, tips: 0 };
    totals.byMethod.set(row.method, {
      amount: method.amount + row.amount,
      tips: method.tips + row.tips,
    });
  }
  revenue = await report<RevenueReport>("revenue");
  tips = await report<TipsReport>("tips");
  exceptions = await report<ExceptionsReport>("exceptions");
}, 120_000);

const sum = <T>(rows: readonly T[], value: (row: T) => number) =>
  rows.reduce((total, row) => total + value(row), 0);

describe("the reports over the demo history", () => {
  it("covers only closed days", () => {
    expect(totals.amount).toBeGreaterThan(0);
    expect([revenue, tips, exceptions].map((answer) => answer.includesOpenDay)).toEqual([
      false,
      false,
      false,
    ]);
  });

  it("revenue: food and drink equals the closed days' method totals, and every split adds up", () => {
    expect(revenue.foodAndDrink.total).toBe(totals.amount);
    // The inn's demo stays have nights on these dates, counted by night (D4).
    expect(revenue.revenue).toBe(totals.amount + revenue.rooms.revenue);
    expect(revenue.foodAndDrink.bar + revenue.foodAndDrink.kitchen).toBe(totals.amount);
    expect(sum(revenue.byDay, (day) => day.bar + day.kitchen)).toBe(totals.amount);
    expect(sum(revenue.byOwner, (owner) => owner.amount)).toBe(totals.amount);
    expect(sum(revenue.bySection, (section) => section.amount)).toBe(totals.amount);
  });

  it("money received by method equals each method's total, overpayments apart", async () => {
    for (const method of revenue.received.methods) {
      expect(method.amount).toBe(totals.byMethod.get(method.method)?.amount ?? 0);
      expect(method.tips).toBe(totals.byMethod.get(method.method)?.tips ?? 0);
    }
    const overpaid = await db.payment.aggregate({
      where: { isOverpayment: true, businessDay: { status: "closed" } },
      _sum: { amount: true },
      _count: true,
    });
    expect(revenue.received.overpayments).toMatchObject({
      amount: overpaid._sum.amount ?? 0,
      count: overpaid._count,
    });
    expect(revenue.received.chargedToRooms.amount).toBe(0);
  });

  it("tips equal the method totals' tips, cash tips the cash total's, over every paid bill", async () => {
    expect(tips.total).toBe(totals.tips);
    expect(sum(tips.owners, (owner) => owner.tips)).toBe(totals.tips);
    expect(sum(tips.owners, (owner) => owner.cashTips)).toBe(
      totals.byMethod.get("cash")?.tips ?? 0,
    );
    const paid = await db.bill.count({
      where: { status: "paid", businessDay: { status: "closed" } },
    });
    expect(sum(tips.owners, (owner) => owner.paidBills)).toBe(paid);
  });

  it("exceptions: the cash differences and the overpayment match the days and the payments", async () => {
    const kind = (name: string) => exceptions.totals.find((total) => total.kind === name);
    const days = await db.businessDay.findMany({ where: { status: "closed" } });
    const differences = days.filter((day) => (day.cashDifference ?? 0) !== 0);
    expect(kind("cash_difference")).toMatchObject({
      count: differences.length,
      amount: sum(differences, (day) => day.cashDifference ?? 0),
    });
    expect(kind("overpayment")?.count).toBe(revenue.received.overpayments.count);
    expect(kind("void")?.count).toBe(
      await db.bill.count({ where: { status: "voided", businessDay: { status: "closed" } } }),
    );
  });
});
