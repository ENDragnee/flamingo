import type { ClosedDayView, PaymentReviewEntry } from "@waldo/contracts";
import { hashPassword } from "@waldo/auth/server";
import { billTotals } from "@waldo/core/billing";
import { daysInRange } from "@waldo/core/reporting";
import { createDb, type Db } from "@waldo/db";
import { newId } from "@waldo/shared";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { seedDemoData } from "../../scripts/demo-data";
import { demoHistory, HISTORY_DAYS, HISTORY_FLOAT } from "../../scripts/demo-history";
import { seedDemoInn } from "../../scripts/demo-inn";
import { seedDemoLounge } from "../../scripts/demo-lounge";
import { seedDemoPayments } from "../../scripts/demo-payments";
import { DEMO_PASSWORD, seedDemoService } from "../../scripts/demo-service";
import { failingChecks, roomOverlaps } from "./demo-inn-helpers";
import { demoSide, failingChecksOf, secondDatabase } from "./demo-history-helpers";
import { get, signedInStaff, signIn } from "./helpers";

/**
 * `pnpm db:seed`'s demo history (FEATURE-0710, task 10.1, EPIC-07/D18): 28
 * closed business days before the demo day, with their bills, payments,
 * tips, exceptions and audit entries, written through `seedDemoService`'s
 * `beforeDay` option as `seed-demo.mjs` does.
 */

// 22:30 in Addis Ababa: the demo day, 26 Dec, opened ten hours ago.
const NOW = new Date("2026-12-26T19:30:00.000Z");
const DAY = 86_400_000;
const dateBefore = (days: number) =>
  new Date(Date.parse(NOW.toISOString().slice(0, 10)) - days * DAY).toISOString().slice(0, 10);
const FIRST = dateBefore(HISTORY_DAYS);
const LAST = dateBefore(1);
const DEMO_OPENED_AT = NOW.getTime() - 10 * 60 * 60_000;

const serviceOptions = (history: boolean) => ({
  hashPassword,
  generateId: newId,
  now: NOW,
  ...(history && { beforeDay: demoHistory({ generateId: newId }) }),
});

/** The actions the history writes (EPIC-07/D18). */
const HISTORY_ACTIONS = [
  "day.opened",
  "day.closed",
  "round.rejected",
  "bill.voided",
  "adjustment.applied",
  "adjustment.requested",
  "adjustment.approved",
  "payment.manual",
  "payment.reviewed",
];

/** `seed-demo.mjs`'s steps, with or without the history. */
async function seedAll(client: Db, history: boolean) {
  await seedDemoData(client);
  const service = await seedDemoService(client, serviceOptions(history));
  await seedDemoPayments(client, { generateId: newId, now: NOW });
  await seedDemoLounge(client, { now: NOW });
  await seedDemoInn(client, { now: NOW });
  return service;
}

/** Every row the history may touch, to compare two runs. */
async function snapshot() {
  return {
    days: await db.businessDay.findMany({ orderBy: { id: "asc" } }),
    totals: await db.dayMethodTotal.findMany({
      orderBy: [{ businessDayId: "asc" }, { method: "asc" }],
    }),
    bills: await db.bill.findMany({ orderBy: { id: "asc" } }),
    rounds: await db.round.findMany({ orderBy: { id: "asc" } }),
    items: await db.roundItem.findMany({ orderBy: { id: "asc" } }),
    tickets: await db.ticket.findMany({ orderBy: { id: "asc" } }),
    counters: await db.ticketCounter.findMany({
      orderBy: [{ businessDayId: "asc" }, { station: "asc" }],
    }),
    adjustments: await db.adjustment.findMany({ orderBy: { id: "asc" } }),
    parts: await db.billPart.findMany({ orderBy: { id: "asc" } }),
    charges: await db.gatewayCharge.findMany({ orderBy: { id: "asc" } }),
    payments: await db.payment.findMany({ orderBy: { id: "asc" } }),
    audit: await db.auditEntry.count(),
  };
}

const historyDays = () =>
  db.businessDay.findMany({
    where: { status: "closed" },
    orderBy: { businessDate: "asc" },
    include: { methodTotals: true, closedBy: { select: { email: true } } },
  });

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await audit.shutdown();
});

// The demo admin approves the large discounts and reviews the payments.
const admin = await signedInStaff("admin", "seed-boss@example.et");

describe("the demo history", () => {
  it("refuses to run in production and writes nothing", async () => {
    await seedDemoData(db);
    vi.stubEnv("NODE_ENV", "production");
    await expect(seedDemoService(db, serviceOptions(true))).rejects.toThrow(
      /not seeded in production/,
    );
    expect(await db.businessDay.count()).toBe(0);
    expect(await db.bill.count()).toBe(0);
    expect(await db.user.count({ where: { email: { endsWith: "@demo.flamingo.test" } } })).toBe(0);
  });

  it("adds 28 closed days before the demo day, and a second run changes nothing", async () => {
    const added = await seedAll(db, true);
    const days = await historyDays();
    const bills = await db.bill.count({ where: { businessDay: { status: "closed" } } });
    expect(added).toMatchObject({
      staff: 11,
      // The history's 28 and the demo day.
      days: HISTORY_DAYS + 1,
      bills: bills + 9,
      dayTotals: await db.dayMethodTotal.count(),
      auditEntries: await db.auditEntry.count({ where: { action: { in: HISTORY_ACTIONS } } }),
    });
    expect(days).toHaveLength(HISTORY_DAYS);
    expect(days.map((day) => day.businessDate.toISOString().slice(0, 10))).toEqual(
      Array.from({ length: HISTORY_DAYS }, (_, i) =>
        new Date(Date.parse(FIRST) + i * DAY).toISOString().slice(0, 10),
      ),
    );
    expect(days.at(-1)!.businessDate.toISOString().slice(0, 10)).toBe(LAST);
    // Opened before the demo day, so day numbers follow the dates.
    const open = await db.businessDay.findFirstOrThrow({ where: { status: "open" } });
    expect(open.number).toBe(HISTORY_DAYS + 1);
    expect(days.at(-1)!.closedAt!.getTime()).toBeLessThan(open.openedAt.getTime());

    const rows = await snapshot();
    expect(await seedDemoService(db, serviceOptions(true))).toEqual({
      staff: 0,
      days: 0,
      bills: 0,
      rounds: 0,
      tickets: 0,
      notifications: 0,
      calls: 0,
    });
    expect(await snapshot()).toEqual(rows);
  }, 60_000);

  it("holds every CHECK of the tables it writes", async () => {
    expect(await failingChecks()).toEqual([]);
    expect(await roomOverlaps()).toBe(0);
    expect(
      await failingChecksOf([
        "BusinessDay",
        "DayMethodTotal",
        "Adjustment",
        "GatewayCharge",
        "Payment",
        "Bill",
        "BillPart",
        "Round",
        "RoundItem",
      ]),
    ).toEqual([]);
    // `ticket_needs_approved_round` held when each ticket was written: its
    // round was approved and its bill on the ticket's day.
    const tickets = await db.ticket.findMany({
      include: { round: { include: { bill: { select: { businessDayId: true } } } } },
    });
    for (const ticket of tickets) {
      expect(ticket.round.bill.businessDayId).toBe(ticket.businessDayId);
      expect(["approved", "served"]).toContain(ticket.round.status);
    }
  });

  it("closes each day as closeDay does, its totals matching its payments", async () => {
    const days = await historyDays();
    const { cookie } = await signIn("dawit@demo.flamingo.test", DEMO_PASSWORD);
    const short: number[] = [];
    for (const day of days) {
      expect(day).toMatchObject({ openingFloat: HISTORY_FLOAT, status: "closed" });
      expect(day.closedBy?.email).toBe("dawit@demo.flamingo.test");
      const payments = await db.payment.findMany({
        where: { businessDayId: day.id, isOverpayment: false },
      });
      const byMethod = new Map<string, { amount: number; tips: number; count: number }>();
      for (const payment of payments) {
        const total = byMethod.get(payment.method) ?? { amount: 0, tips: 0, count: 0 };
        total.amount += payment.amount;
        total.tips += payment.tip;
        total.count += 1;
        byMethod.set(payment.method, total);
      }
      expect(
        Object.fromEntries(
          day.methodTotals.map(({ method, amount, tips, count }) => [
            method,
            { amount, tips, count },
          ]),
        ),
      ).toEqual(Object.fromEntries(byMethod));
      const cash = byMethod.get("cash");
      expect(day.expectedCash).toBe(HISTORY_FLOAT + (cash ? cash.amount + cash.tips : 0));
      expect(day.cashDifference).toBe(day.countedCash! - day.expectedCash!);
      // A difference needs a note (`business_day_note_on_difference`).
      expect(day.cashDifference === 0 || Boolean(day.closeNote)).toBe(true);
      if (day.cashDifference !== 0) short.push(day.cashDifference!);
      // Payments only while the day was open.
      for (const payment of payments) {
        expect(payment.at.getTime()).toBeGreaterThan(day.openedAt.getTime());
        expect(payment.at.getTime()).toBeLessThan(day.closedAt!.getTime());
      }
    }
    expect(short).toEqual([-5_000, 2_000]);

    // The closed day's record, through the route (EPIC-04/D7).
    const response = await get(`/api/v1/days/${days[0]!.id}`, cookie);
    expect(response.status).toBe(200);
    const view = ((await response.json()) as { data: ClosedDayView }).data;
    expect(view).toMatchObject({ expectedCash: days[0]!.expectedCash, cashDifference: 0 });
    expect(view.totals.length).toBe(days[0]!.methodTotals.length);

    // The reports see them (EPIC-07/D3).
    const range = await daysInRange(db, { from: FIRST, to: LAST });
    expect(range.map((day) => day.status)).toEqual(Array(HISTORY_DAYS).fill("closed"));
  });

  it("pays and closes every bill, each part once and in full", async () => {
    const bills = await db.bill.findMany({
      where: { businessDay: { status: "closed" } },
      include: {
        rounds: { include: { items: true, tickets: true } },
        adjustments: true,
        parts: { include: { payments: true, charges: true } },
        table: { select: { label: true } },
      },
    });
    const perDay = new Map<string, { tables: number; tabs: number }>();
    for (const bill of bills) {
      const count = perDay.get(bill.businessDayId) ?? { tables: 0, tabs: 0 };
      if (bill.kind === "tab") count.tabs += 1;
      else count.tables += 1;
      perDay.set(bill.businessDayId, count);
      expect(bill.closedAt).not.toBeNull();
      if (bill.status === "voided") continue;
      expect(bill.status).toBe("paid");
      expect(bill.rounds.every((round) => round.status === "served")).toBe(true);
      expect(
        bill.rounds.flatMap((round) => round.tickets).every((t) => t.status === "served"),
      ).toBe(true);
      // A tab is drinks only.
      const stations = new Set(bill.rounds.flatMap((round) => round.items.map((i) => i.station)));
      expect(bill.kind === "table" || !stations.has("kitchen")).toBe(true);
      const totals = billTotals(
        bill.rounds.flatMap((round) => round.items),
        bill.adjustments,
      );
      expect(bill.adjustments.every((a) => a.amount === totals.amounts.get(a.id))).toBe(true);
      expect(bill.parts.reduce((sum, part) => sum + part.amountDue, 0)).toBe(totals.total);
      for (const part of bill.parts) {
        expect(part.status).toBe("paid");
        const counted = part.payments.filter((payment) => !payment.isOverpayment);
        expect(counted).toHaveLength(1);
        expect(counted[0]!.amount).toBe(part.amountDue);
        expect(part.paidAt).toEqual(counted[0]!.at);
      }
    }
    expect(perDay.size).toBe(HISTORY_DAYS);
    for (const { tables, tabs } of perDay.values()) {
      expect(tabs).toBe(2);
      expect(tables).toBeGreaterThanOrEqual(8);
      expect(tables).toBeLessThanOrEqual(20);
    }

    // Every method, tips on about half, charges through `simulated`.
    const payments = await db.payment.findMany({
      where: { businessDay: { status: "closed" }, isOverpayment: false },
      include: { charge: true },
    });
    expect(new Set(payments.map((payment) => payment.method))).toEqual(
      new Set(["cash", "card", "telebirr", "cbe_birr"]),
    );
    const tipped = payments.filter((payment) => payment.tip > 0).length / payments.length;
    expect(tipped).toBeGreaterThan(0.35);
    expect(tipped).toBeLessThan(0.65);
    for (const payment of payments.filter((row) => row.entry === "gateway")) {
      expect(payment.charge).toMatchObject({
        provider: "simulated",
        status: "succeeded",
        amount: payment.amount + payment.tip,
        tip: payment.tip,
      });
      expect(payment.charge!.txRef).toMatch(/^hist-\d{4}-\d{2}-\d{2}-\d+$/);
      expect(payment.charge!.providerRef).toBe(`SIM-HIST-${payment.charge!.txRef.slice(5)}`);
      expect(payment.reference).toBe(payment.charge!.providerRef);
    }
  });

  it("numbers each day's tickets from B-1 and K-1 in the order rounds were approved", async () => {
    for (const day of await historyDays()) {
      const tickets = await db.ticket.findMany({
        where: { businessDayId: day.id },
        orderBy: [{ approvedAt: "asc" }, { number: "asc" }],
      });
      const counters = await db.ticketCounter.findMany({ where: { businessDayId: day.id } });
      for (const station of ["bar", "kitchen"] as const) {
        const numbers = tickets.filter((t) => t.station === station).map((t) => t.number);
        expect(numbers).toEqual(numbers.map((_, i) => i + 1));
        expect(counters.find((row) => row.station === station)?.last ?? 0).toBe(numbers.length);
      }
    }
  });

  it("shows each kind of exception, with the audit entries the use cases write", async () => {
    const inHistory = { bill: { businessDay: { status: "closed" as const } } };
    const adjustments = await db.adjustment.findMany({ where: inHistory });
    expect(adjustments.every((a) => a.status === "applied")).toBe(true);
    const discounts = adjustments.filter((a) => a.kind !== "comp");
    const comps = adjustments.filter((a) => a.kind === "comp");
    // Under and over the limit, the latter approved by admin.
    expect(discounts).toHaveLength(6);
    expect(discounts.filter((a) => a.decidedById === admin.id)).toHaveLength(2);
    expect(comps).toHaveLength(4);
    expect(comps.filter((a) => a.decidedById === admin.id)).toHaveLength(1);

    const voided = await db.bill.findMany({
      where: { status: "voided" },
      include: { rounds: { include: { tickets: true } } },
    });
    expect(voided).toHaveLength(1);
    expect(voided[0]!.voidReason).toBeTruthy();
    expect(voided[0]!.rounds.map((round) => round.status)).toEqual(["approved", "rejected"]);
    expect(voided[0]!.rounds[1]).toMatchObject({
      rejectReason: "other",
      rejectNote: "Bill voided",
    });
    expect(voided[0]!.rounds[0]!.tickets.every((t) => t.status === "cancelled")).toBe(true);

    const manual = await db.payment.findMany({
      where: { businessDay: { status: "closed" } },
      orderBy: { at: "asc" },
    });
    const typed = manual.filter((p) => p.entry === "pos" && p.manualReason !== null);
    const cbe = manual.filter((p) => p.entry === "manual");
    const over = manual.filter((p) => p.isOverpayment);
    expect(cbe.map((p) => [p.method, p.reviewedById])).toEqual([
      ["cbe_birr", admin.id],
      ["cbe_birr", null],
    ]);
    expect(typed.map((p) => [p.method, p.reviewedById])).toEqual([
      ["card", admin.id],
      ["card", null],
    ]);
    expect(over.map((p) => [p.method, p.entry, p.reviewedById])).toEqual([
      ["telebirr", "gateway", admin.id],
    ]);

    // Admin's review list: the last two days' and the demo day's manual payment.
    const response = await get("/api/v1/payments/review", admin.cookie);
    expect(response.status).toBe(200);
    const review = ((await response.json()) as { data: PaymentReviewEntry[] }).data;
    expect(review.map((entry) => entry.payment.id).sort()).toEqual(
      [
        cbe[1]!.id,
        typed[1]!.id,
        (await db.payment.findFirstOrThrow({ where: { reference: "FT26361DEMO7" } })).id,
      ].sort(),
    );

    const entries = await db.auditEntry.findMany({
      where: { action: { in: HISTORY_ACTIONS } },
      orderBy: { id: "asc" },
    });
    const count = (action: string) => entries.filter((entry) => entry.action === action).length;
    expect(count("day.opened")).toBe(HISTORY_DAYS);
    expect(count("day.closed")).toBe(HISTORY_DAYS);
    expect(count("round.rejected")).toBe(5);
    expect(count("bill.voided")).toBe(1);
    expect(count("payment.manual")).toBe(4);
    expect(count("payment.reviewed")).toBe(3);
    expect(count("adjustment.requested")).toBe(3);
    expect(count("adjustment.approved")).toBe(3);
    expect(count("adjustment.applied")).toBe(adjustments.length - 3);
    // Dated at their moments, written in that order, all before the demo day.
    const times = entries.map((entry) => entry.at.getTime());
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(Math.max(...times)).toBeLessThan(DEMO_OPENED_AT);

    // A rejected round sent again keeps no rejection; only the entry has it.
    for (const entry of entries.filter((e) => e.action === "round.rejected")) {
      const round = await db.round.findUniqueOrThrow({ where: { id: entry.entityId! } });
      expect(round).toMatchObject({ status: "served", rejectReason: null });
      expect(entry.at.getTime()).toBeLessThan(round.sentAt!.getTime());
    }
  });

  it("leaves the demo day and the other seeds' rows as they are without it", async () => {
    const second = await secondDatabase((url) => createDb({ url, poolMax: 1 }));
    try {
      const plain = second.client;
      await plain.user.create({
        data: {
          id: newId(),
          name: "seed-boss",
          email: admin.email,
          role: "admin",
          mustChangePassword: false,
        },
      });
      await seedAll(plain, false);
      expect(await demoSide(db)).toEqual(await demoSide(plain));

      // A database that already had a day gets no history.
      expect(await seedDemoService(plain, serviceOptions(true))).toMatchObject({ days: 0 });
      expect(await plain.businessDay.count()).toBe(1);
    } finally {
      await second.drop();
    }
  }, 60_000);
});
