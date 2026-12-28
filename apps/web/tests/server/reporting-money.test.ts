import {
  countedBillPayments,
  countedBillTotals,
  dashboardDay,
  daysInRange,
  moneyReceived,
  rangeIncludesOpenDay,
  readReport,
  roomNightTotals,
} from "@waldo/core/reporting";
import { ok } from "@waldo/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { createStaff } from "./helpers";
import { checkedInStay, roomType } from "./inn-folio-helpers";

/**
 * The shared repositories of reporting (FEATURE-0701 task 1.4; EPIC-07/D3,
 * D4, D6, D9) against a real database, and the snapshot every answer reads
 * in (D1). The rows are written as the use cases leave them:
 *
 * - 13 December, day A: a cash payment at 01:00 on 14 December, its bill's
 *   overpayment, a room charge reversed with no new room, a room charge
 *   moved to another room, a payment on a bill still open, a folio payment.
 * - 13 December, day B (a second day opened on the same date): one payment.
 * - 14 December, day C, still open: one payment.
 * - Nights of 12 and 13 December on one folio; another folio's 13 December
 *   night reversed.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const at = (date: string, time: string) => new Date(`${date}T${time}:00+03:00`);
const date = (value: string) => new Date(`${value}T00:00:00Z`);

let staffId = "";
const ids = { dayA: "", dayB: "", dayC: "" };

async function openDay(businessDate: string, openedAt: Date) {
  return db.businessDay.create({
    data: {
      businessDate: date(businessDate),
      openingFloat: 200_000,
      openedAt,
      openedById: staffId,
    },
  });
}

async function closeDay(id: string, closedAt: Date) {
  await db.businessDay.update({
    where: { id },
    data: {
      status: "closed",
      closedAt,
      closedById: staffId,
      expectedCash: 200_000,
      countedCash: 200_000,
      cashDifference: 0,
    },
  });
}

/** A one-part tab on `dayId`, `paid` unless said otherwise, with its part. */
async function tab(dayId: string, amountDue: number, status: "paid" | "open" = "paid") {
  const closedAt = status === "paid" ? new Date() : null;
  const bill = await db.bill.create({
    data: {
      kind: "tab",
      tabName: "Reports",
      status,
      ownerId: staffId,
      businessDayId: dayId,
      closedAt,
    },
  });
  const part = await db.billPart.create({
    data: {
      billId: bill.id,
      index: 1,
      mode: "whole",
      amountDue,
      status: status === "paid" ? "paid" : "due",
      paidAt: closedAt,
    },
  });
  return { bill, part };
}

const cash = (partId: string, dayId: string, amount: number, tip: number, when: Date) =>
  db.payment.create({
    data: {
      billPartId: partId,
      method: "cash",
      entry: "counter",
      amount,
      tip,
      takenById: staffId,
      businessDayId: dayId,
      at: when,
    },
  });

/** A room charge as charge to room posts it: the `room` payment and its folio line. */
async function roomCharge(folioId: string, dayId: string, amount: number, tip: number) {
  const { part } = await tab(dayId, amount);
  const payment = await db.payment.create({
    data: {
      billPartId: part.id,
      method: "room",
      entry: "room_charge",
      amount,
      tip,
      takenById: staffId,
      businessDayId: dayId,
    },
  });
  const line = await db.folioLine.create({
    data: {
      folioId,
      kind: "room_charge",
      paymentId: payment.id,
      amount: amount + tip,
      description: "Bar bill",
      postedById: staffId,
      businessDayId: dayId,
    },
  });
  return { payment, line };
}

const reversal = (folioId: string, line: { id: string; amount: number }, dayId: string | null) =>
  db.folioLine.create({
    data: {
      folioId,
      kind: "reversal",
      reversesId: line.id,
      amount: -line.amount,
      reason: "Wrong room",
      description: "Reversal",
      postedById: staffId,
      businessDayId: dayId,
    },
  });

beforeAll(async () => {
  staffId = (await createStaff("cashier", "reports-money@example.et")).id;
  const type = await roomType("Reports Double", 50_000);
  const stay = (guest: string) =>
    checkedInStay({
      typeId: type.id,
      typeName: type.name,
      rate: 50_000,
      guest,
      deskId: staffId,
      nights: ["2026-12-12", "2026-12-13"],
      checkOutDate: "2026-12-14",
    });
  const first = await stay("Abebe Kebede");
  const second = await stay("Sara Tesfaye");
  const third = await stay("Yonas Alemu");

  // Day A, 13 December.
  const dayA = await openDay("2026-12-13", at("2026-12-13", "08:00"));
  ids.dayA = dayA.id;
  const paid = await tab(dayA.id, 10_000);
  await cash(paid.part.id, dayA.id, 10_000, 500, at("2026-12-14", "01:00"));
  // A late provider confirmation after the part was paid (EPIC-04/D9).
  const charge = await db.gatewayCharge.create({
    data: {
      provider: "simulated",
      method: "telebirr",
      billPartId: paid.part.id,
      amount: 2_500,
      phoneMasked: "09•••••344",
      txRef: "reports-late",
      status: "succeeded",
      settledAt: new Date(),
      requestedById: staffId,
      expiresAt: new Date(Date.now() + 600_000),
    },
  });
  await db.payment.create({
    data: {
      billPartId: paid.part.id,
      method: "telebirr",
      entry: "gateway",
      chargeId: charge.id,
      reference: "TB-LATE",
      amount: 2_500,
      isOverpayment: true,
      takenById: staffId,
      businessDayId: dayA.id,
    },
  });
  // Reversed with no new room: written off, amount and tip.
  const writtenOff = await roomCharge(first.folio.id, dayA.id, 90_000, 5_000);
  await reversal(first.folio.id, writtenOff.line, dayA.id);
  // Moved to the right room: the first line reversed, a new one on the other folio.
  const moved = await roomCharge(first.folio.id, dayA.id, 40_000, 1_000);
  await reversal(first.folio.id, moved.line, dayA.id);
  await db.folioLine.create({
    data: {
      folioId: second.folio.id,
      kind: "room_charge",
      paymentId: moved.payment.id,
      amount: 41_000,
      description: "Bar bill, moved",
      postedById: staffId,
      businessDayId: dayA.id,
    },
  });
  // Money received on a bill that is not paid yet: not revenue.
  const open = await tab(dayA.id, 8_000, "open");
  await cash(open.part.id, dayA.id, 4_000, 0, at("2026-12-13", "20:00"));
  // A folio payment: money received, not revenue.
  await db.payment.create({
    data: {
      folioId: third.folio.id,
      method: "cash",
      entry: "counter",
      amount: 20_000,
      takenById: staffId,
      businessDayId: dayA.id,
    },
  });
  await closeDay(dayA.id, at("2026-12-14", "02:00"));

  // Day B, opened on 13 December too.
  const dayB = await openDay("2026-12-13", at("2026-12-14", "03:00"));
  ids.dayB = dayB.id;
  const second13 = await tab(dayB.id, 3_000);
  await cash(second13.part.id, dayB.id, 3_000, 0, at("2026-12-14", "03:30"));
  await closeDay(dayB.id, at("2026-12-14", "04:00"));

  // Day C, 14 December, open.
  const dayC = await openDay("2026-12-14", at("2026-12-14", "09:00"));
  ids.dayC = dayC.id;
  const fourteenth = await tab(dayC.id, 7_000);
  await cash(fourteenth.part.id, dayC.id, 7_000, 200, at("2026-12-14", "12:00"));

  // The second folio's night of 13 December reversed.
  const night = await db.folioLine.findFirstOrThrow({
    where: { folioId: second.folio.id, kind: "night", nightDate: date("2026-12-13") },
  });
  await reversal(second.folio.id, night, null);
});

const on = (from: string, to = from) => ({ range: { from, to } });

describe("counted bill payments (D4)", () => {
  it("counts a payment at 01:00 on the day that was open", async () => {
    const thirteenth = await countedBillPayments(db, on("2026-12-13"));
    const late = thirteenth.find((row) => row.at.getTime() === at("2026-12-14", "01:00").getTime());
    expect(late).toMatchObject({ businessDate: "2026-12-13", amount: 10_000, tip: 500 });
    const fourteenth = await countedBillPayments(db, on("2026-12-14"));
    expect(fourteenth.map((row) => row.amount)).toEqual([7_000]);
  });

  it("leaves out an overpayment, a written-off room charge and a bill not paid; counts a moved charge once", async () => {
    const rows = await countedBillPayments(db, { dayIds: [ids.dayA] });
    expect(rows.map(({ method, amount, tip }) => ({ method, amount, tip }))).toEqual(
      expect.arrayContaining([
        { method: "cash", amount: 10_000, tip: 500 },
        { method: "room", amount: 40_000, tip: 1_000 },
      ]),
    );
    expect(rows).toHaveLength(2);
    expect(await countedBillTotals(db, { dayIds: [ids.dayA] })).toEqual({
      amount: 50_000,
      tips: 1_500,
      count: 2,
    });
  });

  it("counts both days opened on one date on it", async () => {
    expect(await countedBillTotals(db, on("2026-12-13"))).toEqual({
      amount: 53_000,
      tips: 1_500,
      count: 3,
    });
    expect(await countedBillTotals(db, on("2026-12-13", "2026-12-14"))).toEqual({
      amount: 60_000,
      tips: 1_700,
      count: 4,
    });
    expect(await countedBillTotals(db, on("2026-12-15"))).toEqual({ amount: 0, tips: 0, count: 0 });
    expect(await countedBillTotals(db, { dayIds: [] })).toEqual({ amount: 0, tips: 0, count: 0 });
  });
});

describe("room nights (D4)", () => {
  it("counts each night on its date and a reversed night on none", async () => {
    // Three folios with the 12th and the 13th; the second folio's 13th is reversed.
    expect(await roomNightTotals(db, on("2026-12-13").range)).toEqual({
      amount: 100_000,
      nights: 2,
    });
    expect(await roomNightTotals(db, on("2026-12-12").range)).toEqual({
      amount: 150_000,
      nights: 3,
    });
    expect(await roomNightTotals(db, on("2026-12-14").range)).toEqual({ amount: 0, nights: 0 });
  });
});

describe("money received (D9)", () => {
  it("lists every method but room, overpayments apart, and what was charged to rooms", async () => {
    const received = await moneyReceived(db, on("2026-12-13"));
    expect(received.methods).toEqual([
      // 10,000 + 4,000 on an open bill + 20,000 on a folio + 3,000 on day B.
      { method: "cash", amount: 37_000, tips: 500, count: 4 },
      { method: "card", amount: 0, tips: 0, count: 0 },
      { method: "telebirr", amount: 0, tips: 0, count: 0 },
      { method: "cbe_birr", amount: 0, tips: 0, count: 0 },
      { method: "mpesa", amount: 0, tips: 0, count: 0 },
    ]);
    expect(received.overpayments).toEqual({ amount: 2_500, tips: 0, count: 1 });
    // The moved charge, once; the written-off one is not.
    expect(received.chargedToRooms).toEqual({ amount: 40_000, count: 1 });
  });
});

describe("business days (D3, D6)", () => {
  it("lists the days of a range and says whether the open one is in it", async () => {
    const days = await daysInRange(db, on("2026-12-13", "2026-12-14").range);
    expect(days.map((day) => day.id)).toEqual([ids.dayA, ids.dayB, ids.dayC]);
    expect(days.map((day) => day.businessDate)).toEqual(["2026-12-13", "2026-12-13", "2026-12-14"]);
    expect(await rangeIncludesOpenDay(db, on("2026-12-13").range)).toBe(false);
    expect(await rangeIncludesOpenDay(db, on("2026-12-14").range)).toBe(true);
  });

  it("puts the open day on the dashboard", async () => {
    expect(await dashboardDay(db)).toMatchObject({
      id: ids.dayC,
      status: "open",
      businessDate: "2026-12-14",
    });
  });
});

describe("readReport (D1)", () => {
  it("reads one snapshot: a payment committed during the read changes nothing in it", async () => {
    const result = await readReport({ db }, async (tx) => {
      const before = await countedBillTotals(tx, { dayIds: [ids.dayC] });
      const { part } = await tab(ids.dayC, 1_000);
      await cash(part.id, ids.dayC, 1_000, 0, new Date());
      const after = await countedBillTotals(tx, { dayIds: [ids.dayC] });
      return ok({ before, after });
    });
    expect(result.ok && result.value.before).toEqual(result.ok && result.value.after);
    expect(await countedBillTotals(db, { dayIds: [ids.dayC] })).toMatchObject({ amount: 8_000 });
  });

  it("refuses a write", async () => {
    await expect(
      readReport({ db }, async (tx) => {
        await tx.$executeRaw`UPDATE "VenueSettings" SET "lateTicketMinutes" = 20`;
        return ok(null);
      }),
    ).rejects.toThrow(/read-only/);
  });

  it("answers unavailable when a statement runs past the timeout", async () => {
    const result = await readReport(
      { db },
      async (tx) => {
        await tx.$queryRaw`SELECT pg_sleep(2)`;
        return ok(null);
      },
      { statementTimeoutMs: 100 },
    );
    expect(result).toEqual({
      ok: false,
      error: { code: "unavailable", message: "This report took too long. Choose a shorter range." },
    });
  });
});

describe("sums past the int range", () => {
  it("adds up more than 2^31 santim (about 21.47M ETB) without an overflow", async () => {
    // Runs last: it adds two 15M ETB payments to the open day C.
    for (const _ of [1, 2]) {
      const { part } = await tab(ids.dayC, 1_500_000_000);
      await cash(part.id, ids.dayC, 1_500_000_000, 0, at("2026-12-14", "13:00"));
    }
    const totals = await countedBillTotals(db, { dayIds: [ids.dayC] });
    expect(totals.amount).toBe(3_000_008_000);
    const received = await moneyReceived(db, { dayIds: [ids.dayC] });
    expect(received.methods.find((row) => row.method === "cash")?.amount).toBe(3_000_008_000);
  });
});
