import type { TipsReport } from "@waldo/contracts";
import { countedBillTotals } from "@waldo/core/reporting";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { auditEntries, createStaff, get, signedInStaff } from "./helpers";
import { checkedInStay, roomType } from "./inn-folio-helpers";
import { dataOf } from "./service-helpers";

/**
 * The tips report and its export (FEATURE-0704; EPIC-07/D4, D10, D14;
 * reporting spec "Waiter tips", "Tip on a room charge") through the mounted
 * API, against a real database. The rows are written as the use cases
 * leave them:
 *
 * - 10 December, closed: Abel's cash and card bills; Bethel's bill charged
 *   to a room with a 100 ETB tip; Dawit's (bartender) card bill; Hana's
 *   bill with no tip; Liya's (deactivated) bill whose only tip is on an
 *   overpayment; Abel's room charge reversed with no new room (written
 *   off); Kebede's bill still open, with a tip.
 * - 11 December, open: Dawit's cash bill.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const at = (date: string, time: string) => new Date(`${date}T${time}:00+03:00`);
const date = (value: string) => new Date(`${value}T00:00:00Z`);

const admin = await signedInStaff("admin", "tips-admin@example.et");
const staff = {
  abel: await createStaff("waiter", "tips-abel@example.et"),
  bethel: await createStaff("waiter", "tips-bethel@example.et"),
  dawit: await createStaff("bartender", "tips-dawit@example.et"),
  hana: await createStaff("waiter", "tips-hana@example.et"),
  kebede: await createStaff("waiter", "tips-kebede@example.et"),
  liya: await createStaff("waiter", "tips-liya@example.et"),
};

async function openDay(businessDate: string) {
  return db.businessDay.create({
    data: {
      businessDate: date(businessDate),
      openingFloat: 0,
      openedAt: at(businessDate, "08:00"),
      openedById: admin.id,
    },
  });
}

/** A one-part tab owned by `ownerId` on `dayId`, `paid` unless said otherwise. */
async function tab(
  ownerId: string,
  dayId: string,
  amountDue: number,
  status: "paid" | "open" = "paid",
) {
  const closedAt = status === "paid" ? new Date() : null;
  const bill = await db.bill.create({
    data: { kind: "tab", tabName: "Tips", status, ownerId, businessDayId: dayId, closedAt },
  });
  return db.billPart.create({
    data: {
      billId: bill.id,
      index: 1,
      mode: "whole",
      amountDue,
      status: status === "paid" ? "paid" : "due",
      paidAt: closedAt,
    },
  });
}

/** A cash payment at the counter or a card payment on the POS, as payment takes them. */
const pay = (partId: string, dayId: string, method: "cash" | "card", amount: number, tip: number) =>
  db.payment.create({
    data: {
      billPartId: partId,
      method,
      entry: method === "cash" ? "counter" : "pos",
      reference: method === "card" ? "POS-TIPS" : null,
      amount,
      tip,
      takenById: admin.id,
      businessDayId: dayId,
    },
  });

/** A provider's late confirmation after the part was already paid (EPIC-04/D9). */
async function overpayment(partId: string, dayId: string, amount: number, tip: number) {
  const charge = await db.gatewayCharge.create({
    data: {
      provider: "simulated",
      method: "telebirr",
      billPartId: partId,
      amount: amount + tip,
      tip,
      phoneMasked: "09•••••344",
      txRef: "tips-late",
      status: "succeeded",
      settledAt: new Date(),
      requestedById: admin.id,
      expiresAt: new Date(Date.now() + 600_000),
    },
  });
  return db.payment.create({
    data: {
      billPartId: partId,
      method: "telebirr",
      entry: "gateway",
      chargeId: charge.id,
      reference: "TB-TIPS-LATE",
      amount,
      tip,
      isOverpayment: true,
      takenById: admin.id,
      businessDayId: dayId,
    },
  });
}

/** A bill charged to the room, as charge to room posts it: the `room` payment and its line. */
async function roomCharge(
  ownerId: string,
  folioId: string,
  dayId: string,
  amount: number,
  tip: number,
) {
  const part = await tab(ownerId, dayId, amount);
  const payment = await db.payment.create({
    data: {
      billPartId: part.id,
      method: "room",
      entry: "room_charge",
      amount,
      tip,
      takenById: ownerId,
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
      postedById: ownerId,
      businessDayId: dayId,
    },
  });
  return line;
}

beforeAll(async () => {
  const type = await roomType("Tips Double", 50_000);
  const stay = (guest: string) =>
    checkedInStay({
      typeId: type.id,
      typeName: type.name,
      rate: 50_000,
      guest,
      deskId: admin.id,
      nights: ["2026-12-10"],
      checkOutDate: "2026-12-12",
    });
  const first = await stay("Abebe Kebede");
  const second = await stay("Sara Tesfaye");

  const tenth = await openDay("2026-12-10");
  await pay((await tab(staff.abel.id, tenth.id, 10_000)).id, tenth.id, "cash", 10_000, 1_000);
  await pay((await tab(staff.abel.id, tenth.id, 20_000)).id, tenth.id, "card", 20_000, 2_000);
  await roomCharge(staff.bethel.id, first.folio.id, tenth.id, 60_000, 10_000);
  await pay((await tab(staff.dawit.id, tenth.id, 15_000)).id, tenth.id, "card", 15_000, 3_000);
  await pay((await tab(staff.hana.id, tenth.id, 5_000)).id, tenth.id, "cash", 5_000, 0);
  // Liya's tip is only on a late confirmation after the part was paid (EPIC-04/D9).
  const liya = await tab(staff.liya.id, tenth.id, 5_000);
  await pay(liya.id, tenth.id, "cash", 5_000, 0);
  await overpayment(liya.id, tenth.id, 2_500, 300);
  await db.user.update({ where: { id: staff.liya.id }, data: { banned: true } });
  // Reversed with no new room: written off, amount and tip (D4).
  const writtenOff = await roomCharge(staff.abel.id, second.folio.id, tenth.id, 90_000, 5_000);
  await db.folioLine.create({
    data: {
      folioId: second.folio.id,
      kind: "reversal",
      reversesId: writtenOff.id,
      amount: -writtenOff.amount,
      reason: "Wrong room",
      description: "Reversal",
      postedById: admin.id,
      businessDayId: tenth.id,
    },
  });
  // Money on a bill that is not paid yet: Kebede owns no paid bill.
  await pay((await tab(staff.kebede.id, tenth.id, 8_000, "open")).id, tenth.id, "cash", 4_000, 400);
  await db.businessDay.update({
    where: { id: tenth.id },
    data: {
      status: "closed",
      closedAt: at("2026-12-11", "02:00"),
      closedById: admin.id,
      expectedCash: 15_000,
      countedCash: 15_000,
      cashDifference: 0,
    },
  });

  const eleventh = await openDay("2026-12-11");
  await pay((await tab(staff.dawit.id, eleventh.id, 4_000)).id, eleventh.id, "cash", 4_000, 700);
});

async function tipsOf(from: string, to: string): Promise<TipsReport> {
  const response = await get(`/api/v1/reports/tips?from=${from}&to=${to}`, admin.cookie);
  expect(response.status).toBe(200);
  return dataOf<TipsReport>(response);
}

/** Each owner's line as `[name, tips, cashTips, paidBills]`, in the report's order. */
const lines = (report: TipsReport) =>
  report.owners.map((line) => [line.owner.name, line.tips, line.cashTips, line.paidBills]);

describe("the tips report (D10)", () => {
  it("lists each owner of a paid bill with tips, cash tips and paid bills (Waiter tips)", async () => {
    const report = await tipsOf("2026-12-10", "2026-12-10");
    expect(report).toMatchObject({ from: "2026-12-10", to: "2026-12-10", includesOpenDay: false });
    expect(lines(report)).toEqual([
      ["tips-bethel", 10_000, 0, 1],
      // Abel and Dawit tie on tips: by name. Abel's written-off bill is still a paid bill.
      ["tips-abel", 3_000, 1_000, 3],
      ["tips-dawit", 3_000, 0, 1],
      ["tips-hana", 0, 0, 1],
      ["tips-liya", 0, 0, 1],
    ]);
    expect(report.total).toBe(16_000);
  });

  it("gives each owner's role and whether the account is deactivated", async () => {
    const report = await tipsOf("2026-12-10", "2026-12-10");
    const owner = (name: string) => report.owners.find((line) => line.owner.name === name)?.owner;
    expect(owner("tips-dawit")).toEqual({
      id: staff.dawit.id,
      name: "tips-dawit",
      role: { key: "bartender", name: "Bartender" },
      deactivated: false,
    });
    expect(owner("tips-liya")).toMatchObject({
      role: { key: "waiter", name: "Waiter" },
      deactivated: true,
    });
  });

  it("counts a tip on a room charge on the day it was charged (Tip on a room charge)", async () => {
    const report = await tipsOf("2026-12-10", "2026-12-10");
    expect(report.owners[0]).toMatchObject({ owner: { id: staff.bethel.id }, tips: 10_000 });
  });

  it("leaves out an overpayment's tip, a written-off room charge's tip and a bill not paid", async () => {
    const report = await tipsOf("2026-12-10", "2026-12-10");
    const ids = report.owners.map((line) => line.owner.id);
    expect(ids).not.toContain(staff.kebede.id);
    expect(report.owners.find((line) => line.owner.id === staff.liya.id)?.tips).toBe(0);
    // Abel's 5,000 tip on the reversed room charge is not in his 3,000.
    expect(report.owners.find((line) => line.owner.id === staff.abel.id)?.tips).toBe(3_000);
  });

  it("agrees with the counted payments' tips (D4)", async () => {
    for (const [from, to] of [
      ["2026-12-10", "2026-12-10"],
      ["2026-12-10", "2026-12-11"],
    ] as const) {
      const report = await tipsOf(from, to);
      const counted = await countedBillTotals(db, { range: { from, to } });
      expect(report.total).toBe(counted.tips);
    }
  });

  it("adds the open day's figures and says so (Open day in the range)", async () => {
    const report = await tipsOf("2026-12-10", "2026-12-11");
    expect(report.includesOpenDay).toBe(true);
    expect(lines(report).slice(0, 3)).toEqual([
      ["tips-bethel", 10_000, 0, 1],
      ["tips-dawit", 3_700, 700, 2],
      ["tips-abel", 3_000, 1_000, 3],
    ]);
    expect(report.total).toBe(16_700);
  });

  it("is empty for a range with no paid bill", async () => {
    expect(await tipsOf("2026-12-12", "2026-12-20")).toEqual({
      from: "2026-12-12",
      to: "2026-12-20",
      includesOpenDay: false,
      total: 0,
      owners: [],
    });
  });
});

/** The file's text after its byte-order mark, which `Response.text()` would drop unseen. */
async function csvText(response: Response): Promise<string> {
  const bytes = new Uint8Array(await response.arrayBuffer());
  expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  return new TextDecoder().decode(bytes.slice(3));
}

describe("the tips export (D14)", () => {
  it("has one row per owner of the report, in its order, and writes report.exported", async () => {
    const report = await tipsOf("2026-12-10", "2026-12-11");
    const before = (await auditEntries("report.exported", admin.id)).length;

    const response = await get(
      "/api/v1/reports/tips/export?from=2026-12-10&to=2026-12-11",
      admin.cookie,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="flamingo-tips-2026-12-10-to-2026-12-11.csv"',
    );
    const rows = (await csvText(response)).split("\r\n");
    expect(rows.at(-1)).toBe("");
    expect(rows.slice(0, -1)).toEqual([
      "Staff member,Role,Tips (ETB),Cash tips (ETB),Paid bills",
      "tips-bethel,Waiter,100.00,0.00,1",
      "tips-dawit,Bartender,37.00,7.00,2",
      "tips-abel,Waiter,30.00,10.00,3",
      "tips-hana,Waiter,0.00,0.00,1",
      "tips-liya,Waiter,0.00,0.00,1",
    ]);
    // The rows are the report's lines.
    expect(rows.slice(1, -1).map((row) => row.split(",")[0])).toEqual(
      report.owners.map((line) => line.owner.name),
    );

    const entries = await auditEntries("report.exported", admin.id);
    expect(entries).toHaveLength(before + 1);
    expect(entries.at(-1)).toMatchObject({
      entityType: "report",
      entityId: "tips",
      category: "security",
      after: { from: "2026-12-10", to: "2026-12-11", rows: 5 },
    });
  });

  it("writes a header alone for a range with no paid bill, and records it", async () => {
    const response = await get(
      "/api/v1/reports/tips/export?from=2026-12-12&to=2026-12-12",
      admin.cookie,
    );
    expect(response.status).toBe(200);
    expect(await csvText(response)).toBe(
      "Staff member,Role,Tips (ETB),Cash tips (ETB),Paid bills\r\n",
    );
    expect((await auditEntries("report.exported", admin.id)).at(-1)).toMatchObject({
      entityId: "tips",
      after: { from: "2026-12-12", to: "2026-12-12", rows: 0 },
    });
  });

  it("refuses a range the wrong way round before writing anything", async () => {
    const before = (await auditEntries("report.exported", admin.id)).length;
    const response = await get(
      "/api/v1/reports/tips/export?from=2026-12-11&to=2026-12-10",
      admin.cookie,
    );
    expect(response.status).toBe(422);
    expect(await auditEntries("report.exported", admin.id)).toHaveLength(before);
  });
});
