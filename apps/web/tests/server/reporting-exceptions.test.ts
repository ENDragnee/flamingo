import type { ExceptionsReport, ExceptionView } from "@waldo/contracts";
import { MAX_EXPORT_ROWS, REPORT_MESSAGES } from "@waldo/contracts";
import { encodeCursor } from "@waldo/core/reporting";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { createStaff, get, signedInStaff } from "./helpers";
import { checkedInStay, roomType } from "./inn-folio-helpers";
import { dataOf, errorOf, menuItem } from "./service-helpers";

/**
 * The exceptions report and its export (FEATURE-0705; EPIC-07/D11, D12,
 * D14) through the mounted API, against a real database. The rows are
 * written as the use cases leave them:
 *
 * - The week of 7 to 13 December: on 10 December's day, discounts and a
 *   comp (one that waited for approval, one on an open bill, one waiting,
 *   one declined), two voids and a bill left without ordering, a rejected
 *   round sent again, manual payments (one on a folio at 01:00 the next
 *   morning), an overpayment, folio reversals (one moved to another room),
 *   and the day closed 150 ETB short; 11 December closed even; 12 December
 *   still open, with a night reversed and no business day on the line.
 * - November: 120 exceptions, 80 of them at one instant, for the paging.
 * - October: 10,001 manual payments, for the export's limit.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const at = (date: string, time: string) => new Date(`${date}T${time}:00+03:00`);
const date = (value: string) => new Date(`${value}T00:00:00Z`);

const admin = await signedInStaff("admin", "exceptions-boss@example.et");
const waiter = await createStaff("waiter", "exceptions-waiter@example.et");
const cashier = await createStaff("cashier", "exceptions-cashier@example.et");
const desk = await createStaff("front_desk", "exceptions-desk@example.et");

const novemberIds: string[] = [];
const ids = {
  discountA: "",
  comp: "",
  discountC: "",
  openBillDiscount: "",
  waiting: "",
  declined: "",
  billA: "",
  billC: "",
  voided: "",
  voidedWithDiscount: "",
  leftWithoutOrdering: "",
  rejection: "",
  manual: "",
  typedCard: "",
  plainCard: "",
  folioManual: "",
  overpayment: "",
  closedShort: "",
  closedEven: "",
  chargeReversal: "",
  movedReversal: "",
  nightReversal: "",
};
const stays = { first: { room: "", folio: "" }, second: { room: "" } };
let serveId = "";
let menuItemId = "";

async function openDay(businessDate: string, openedAt: Date) {
  return db.businessDay.create({
    data: {
      businessDate: date(businessDate),
      openingFloat: 200_000,
      openedAt,
      openedById: cashier.id,
    },
  });
}

async function closeDay(id: string, closedAt: Date, counted: number, note: string | null) {
  await db.businessDay.update({
    where: { id },
    data: {
      status: "closed",
      closedAt,
      closedById: cashier.id,
      expectedCash: 200_000,
      countedCash: counted,
      cashDifference: counted - 200_000,
      closeNote: note,
    },
  });
}

/** A tab on the day with one part; `paid`, `open` or `voided` (by admin). */
async function tab(
  dayId: string,
  tabName: string,
  status: "paid" | "open" | "voided" = "paid",
  voidReason = "Wrong order",
  closedAt: Date | null = status === "open" ? null : new Date(),
) {
  const bill = await db.bill.create({
    data: {
      kind: "tab",
      tabName,
      status,
      ownerId: waiter.id,
      businessDayId: dayId,
      closedAt,
      ...(status === "voided" && { voidedById: admin.id, voidReason }),
    },
  });
  const part = await db.billPart.create({
    data: {
      billId: bill.id,
      index: 1,
      mode: "whole",
      amountDue: 100_000,
      status: status === "paid" ? "paid" : status === "open" ? "due" : "replaced",
      paidAt: status === "paid" ? new Date() : null,
    },
  });
  return { bill, part };
}

/** A round on the bill with its lines (name, unit price, quantity). */
async function round(
  billId: string,
  seq: number,
  status: "pending" | "rejected" | "approved" | "served",
  lines: [name: string, unitPrice: number, quantity: number][],
) {
  const row = await db.round.create({
    data: { billId, seq, status, createdById: waiter.id, sentAt: new Date() },
  });
  const items = [];
  for (const [itemName, unitPrice, quantity] of lines) {
    items.push(
      await db.roundItem.create({
        data: {
          roundId: row.id,
          menuItemId,
          serveId,
          itemName,
          serveName: "Regular",
          station: "kitchen",
          unitPrice,
          quantity,
        },
      }),
    );
  }
  return { round: row, items };
}

async function adjustment(data: {
  billId: string;
  roundItemId?: string;
  kind: "discount_percent" | "discount_amount" | "comp";
  amount: number;
  reason: string;
  status: "applied" | "pending_approval" | "declined";
  requestedAt: Date;
  decidedAt?: Date;
}) {
  const value =
    data.kind === "comp" ? 0 : data.kind === "discount_percent" ? 1_000 : Math.max(data.amount, 1);
  const row = await db.adjustment.create({
    data: {
      billId: data.billId,
      roundItemId: data.roundItemId ?? null,
      kind: data.kind,
      value,
      amount: data.amount,
      reason: data.reason,
      status: data.status,
      requestedById: waiter.id,
      requestedAt: data.requestedAt,
      ...(data.decidedAt && { decidedById: admin.id, decidedAt: data.decidedAt }),
    },
  });
  return row.id;
}

/** A room charge as charge to room posts it: the `room` payment and its folio line. */
async function roomCharge(dayId: string, folioId: string, amount: number, tip: number) {
  const { part } = await tab(dayId, "Room bill");
  const payment = await db.payment.create({
    data: {
      billPartId: part.id,
      method: "room",
      entry: "room_charge",
      amount,
      tip,
      takenById: waiter.id,
      businessDayId: dayId,
    },
  });
  return db.folioLine.create({
    data: {
      folioId,
      kind: "room_charge",
      paymentId: payment.id,
      amount: amount + tip,
      description: "Bar bill",
      postedById: waiter.id,
      businessDayId: dayId,
    },
  });
}

const reversal = (
  folioId: string,
  line: { id: string; amount: number },
  reason: string,
  postedAt: Date,
  dayId: string | null,
) =>
  db.folioLine.create({
    data: {
      folioId,
      kind: "reversal",
      reversesId: line.id,
      amount: -line.amount,
      reason,
      description: "Reversed",
      postedById: desk.id,
      businessDayId: dayId,
      postedAt,
    },
  });

/** A manual folio payment, as the folio's "Record payment" leaves one when the provider is down. */
const folioManual = (folioId: string, dayId: string, when: Date, takenById = desk.id) => ({
  folioId,
  method: "cbe_birr" as const,
  entry: "manual" as const,
  reference: "CBE-7",
  manualReason: "No signal",
  amount: 20_000,
  takenById,
  businessDayId: dayId,
  at: when,
});

beforeAll(async () => {
  const item = await menuItem(admin.cookie, "Exceptions tibs", "kitchen", 40_000);
  serveId = item.serveId;
  menuItemId = item.id;
  const type = await roomType("Exceptions Double", 50_000);
  const stay = (guest: string, nights: string[], checkOutDate: string) =>
    checkedInStay({
      typeId: type.id,
      typeName: type.name,
      rate: 50_000,
      guest,
      deskId: desk.id,
      nights,
      checkOutDate,
    });
  const first = await stay("Sara Tesfaye", ["2026-12-09", "2026-12-10"], "2026-12-14");
  const second = await stay("Yonas Alemu", ["2026-12-09", "2026-12-10"], "2026-12-14");
  stays.first = { room: first.room.number, folio: first.folio.id };
  stays.second = { room: second.room.number };

  // ── 10 December ──
  const day = await openDay("2026-12-10", at("2026-12-10", "08:00"));
  const a = await tab(day.id, "Abebe");
  ids.billA = a.bill.id;
  const served = await round(a.bill.id, 1, "served", [
    ["Tibs", 40_000, 1],
    ["Coffee", 5_000, 2],
  ]);
  ids.discountA = await adjustment({
    billId: a.bill.id,
    kind: "discount_percent",
    amount: 4_000,
    reason: "Regular guest",
    status: "applied",
    requestedAt: at("2026-12-10", "10:00"),
    decidedAt: at("2026-12-10", "10:05"),
  });
  ids.comp = await adjustment({
    billId: a.bill.id,
    roundItemId: served.items[1]!.id,
    kind: "comp",
    amount: 10_000,
    reason: "Cold coffee",
    status: "applied",
    requestedAt: at("2026-12-10", "10:10"),
  });
  ids.waiting = await adjustment({
    billId: a.bill.id,
    kind: "discount_amount",
    amount: 3_000,
    reason: "Asked for more",
    status: "pending_approval",
    requestedAt: at("2026-12-10", "10:20"),
  });
  ids.declined = await adjustment({
    billId: a.bill.id,
    kind: "discount_amount",
    amount: 3_000,
    reason: "Asked again",
    status: "declined",
    requestedAt: at("2026-12-10", "10:25"),
    decidedAt: at("2026-12-10", "10:30"),
  });

  const open = await tab(day.id, "Still open", "open");
  ids.openBillDiscount = await adjustment({
    billId: open.bill.id,
    kind: "discount_amount",
    amount: 1_000,
    reason: "Not paid yet",
    status: "applied",
    requestedAt: at("2026-12-10", "10:40"),
  });

  const c = await tab(day.id, '=HYPERLINK("x")');
  ids.billC = c.bill.id;
  ids.discountC = await adjustment({
    billId: c.bill.id,
    kind: "discount_amount",
    amount: 1_000,
    reason: "Birthday",
    status: "applied",
    requestedAt: at("2026-12-10", "11:00"),
  });

  // Rejected as "Item unavailable", then sent again: only the entry keeps the rejection.
  const rejectedOn = await tab(day.id, "Rejected tab", "open");
  await round(rejectedOn.bill.id, 1, "served", [["Tea", 2_000, 1]]);
  const again = await round(rejectedOn.bill.id, 2, "approved", [["Juice", 6_000, 1]]);
  const entry = await db.auditEntry.create({
    data: {
      at: at("2026-12-10", "12:00"),
      actorId: cashier.id,
      actorLabel: cashier.name,
      action: "round.rejected",
      entityType: "round",
      entityId: again.round.id,
      before: { status: "pending" },
      after: { status: "rejected", reason: "item_unavailable", note: "Out of juice" },
    },
  });
  ids.rejection = String(entry.id);

  // Payments: manual on a bill, a typed card with a reason, a card read by the terminal.
  ids.manual = (
    await db.payment.create({
      data: {
        billPartId: a.part.id,
        method: "telebirr",
        entry: "manual",
        reference: "TB-123",
        manualReason: "Provider down",
        amount: 31_000,
        tip: 1_000,
        takenById: cashier.id,
        businessDayId: day.id,
        at: at("2026-12-10", "13:00"),
      },
    })
  ).id;
  ids.typedCard = (
    await db.payment.create({
      data: {
        billPartId: c.part.id,
        method: "card",
        entry: "pos",
        reference: "POS-9",
        manualReason: "Terminal offline, card typed",
        amount: 9_000,
        takenById: cashier.id,
        businessDayId: day.id,
        at: at("2026-12-10", "13:30"),
      },
    })
  ).id;
  const plain = await tab(day.id, "Plain");
  ids.plainCard = (
    await db.payment.create({
      data: {
        billPartId: plain.part.id,
        method: "card",
        entry: "pos",
        reference: "POS-1",
        amount: 5_000,
        takenById: cashier.id,
        businessDayId: day.id,
        at: at("2026-12-10", "13:40"),
      },
    })
  ).id;
  // A late provider confirmation after the part was paid, already reviewed.
  const charge = await db.gatewayCharge.create({
    data: {
      provider: "simulated",
      method: "telebirr",
      billPartId: a.part.id,
      amount: 2_500,
      phoneMasked: "09•••••344",
      txRef: "exceptions-late",
      status: "succeeded",
      settledAt: new Date(),
      requestedById: cashier.id,
      expiresAt: new Date(Date.now() + 600_000),
    },
  });
  ids.overpayment = (
    await db.payment.create({
      data: {
        billPartId: a.part.id,
        method: "telebirr",
        entry: "gateway",
        chargeId: charge.id,
        reference: "TB-LATE",
        amount: 2_500,
        isOverpayment: true,
        reviewedById: admin.id,
        reviewedAt: at("2026-12-10", "18:00"),
        takenById: cashier.id,
        businessDayId: day.id,
        at: at("2026-12-10", "14:00"),
      },
    })
  ).id;

  // Voids: 800 ETB served (a rejected round left out), and one with a discount.
  const voided = await tab(day.id, "Voided", "voided", "Wrong order", at("2026-12-10", "15:00"));
  ids.voided = voided.bill.id;
  await round(voided.bill.id, 1, "served", [["Tibs", 40_000, 2]]);
  await round(voided.bill.id, 2, "rejected", [["Tibs", 30_000, 1]]);
  const discounted = await tab(
    day.id,
    "Voided too",
    "voided",
    "Guest left",
    at("2026-12-10", "15:30"),
  );
  ids.voidedWithDiscount = discounted.bill.id;
  await round(discounted.bill.id, 1, "approved", [["Tibs", 25_000, 2]]);
  await adjustment({
    billId: discounted.bill.id,
    kind: "discount_amount",
    amount: 5_000,
    reason: "Slow service",
    status: "applied",
    requestedAt: at("2026-12-10", "15:10"),
  });
  const empty = await tab(
    day.id,
    "Reservation",
    "voided",
    "Left without ordering",
    at("2026-12-10", "15:45"),
  );
  ids.leftWithoutOrdering = empty.bill.id;

  // Folio reversals: a room charge written off, and one moved to the second room.
  const writtenOff = await roomCharge(day.id, first.folio.id, 90_000, 5_000);
  ids.chargeReversal = (
    await reversal(first.folio.id, writtenOff, "Wrong guest", at("2026-12-10", "17:00"), day.id)
  ).id;
  const moved = await roomCharge(day.id, first.folio.id, 40_000, 0);
  const movedAt = at("2026-12-10", "17:30");
  ids.movedReversal = (
    await reversal(first.folio.id, moved, "Belongs next door", movedAt, day.id)
  ).id;
  await db.folioLine.create({
    data: {
      folioId: second.folio.id,
      kind: "room_charge",
      paymentId: moved.paymentId,
      amount: moved.amount,
      description: "Bar bill · from room",
      postedById: desk.id,
      businessDayId: day.id,
      postedAt: movedAt,
    },
  });

  // A manual folio payment at 01:00 on 11 December, while 10 December's day is open.
  ids.folioManual = (
    await db.payment.create({
      data: folioManual(first.folio.id, day.id, at("2026-12-11", "01:00")),
    })
  ).id;
  ids.closedShort = day.id;
  await closeDay(day.id, at("2026-12-11", "02:00"), 185_000, "Change given twice");

  // ── 11 December, closed even ──
  const even = await openDay("2026-12-11", at("2026-12-11", "08:00"));
  ids.closedEven = even.id;
  await closeDay(even.id, at("2026-12-11", "23:00"), 200_000, null);

  // ── November: 120 exceptions for the paging ──
  // 120 exceptions: 20 discounts and 60 manual payments at one instant, 40 earlier.
  const november = await openDay("2026-11-10", at("2026-11-10", "08:00"));
  const same = at("2026-11-10", "20:00");
  const { bill } = await tab(november.id, "November");
  for (let index = 0; index < 20; index++) {
    novemberIds.push(
      await adjustment({
        billId: bill.id,
        kind: "discount_amount",
        amount: 100,
        reason: `November ${index}`,
        status: "applied",
        requestedAt: same,
      }),
    );
  }
  const payments = await db.payment.createManyAndReturn({
    data: [
      ...Array.from({ length: 60 }, () => folioManual(first.folio.id, november.id, same)),
      ...Array.from({ length: 40 }, (_, index) =>
        folioManual(first.folio.id, november.id, new Date(same.getTime() - (index + 1) * 60_000)),
      ),
    ],
    select: { id: true },
  });
  novemberIds.push(...payments.map((payment) => payment.id));
  await closeDay(november.id, at("2026-11-10", "23:00"), 200_000, null);

  // ── October: one more row than an export takes ──
  const october = await openDay("2026-10-05", at("2026-10-05", "08:00"));
  const start = at("2026-10-05", "09:00").getTime();
  await db.payment.createMany({
    data: Array.from({ length: MAX_EXPORT_ROWS + 1 }, (_, index) =>
      folioManual(
        first.folio.id,
        october.id,
        new Date(start + index * 1_000),
        index === 0 ? cashier.id : desk.id,
      ),
    ),
  });
  await closeDay(october.id, at("2026-10-05", "23:00"), 200_000, null);

  // ── 12 December, still open: one open day at a time ──
  await openDay("2026-12-12", at("2026-12-12", "08:00"));

  // The second folio's night of 10 December, reversed with no business day on the line.
  const night = await db.folioLine.findFirstOrThrow({
    where: { folioId: second.folio.id, kind: "night", nightDate: date("2026-12-10") },
  });
  ids.nightReversal = (
    await reversal(second.folio.id, night, "Guest left early", at("2026-12-13", "00:30"), null)
  ).id;
});

const report = (query: string) => get(`/api/v1/reports/exceptions?${query}`, admin.cookie);
async function reportOf(query: string): Promise<ExceptionsReport> {
  const response = await report(query);
  expect(response.status).toBe(200);
  return dataOf<ExceptionsReport>(response);
}
const WEEK = "from=2026-12-07&to=2026-12-13";
const find = (list: ExceptionView[], id: string) => list.find((row) => row.id === id);
const person = (user: { id: string; name: string }) => ({ id: user.id, name: user.name });

describe("the exceptions of a range (D11)", () => {
  it("lists every kind newest first, then by kind, with the totals and the open day", async () => {
    const week = await reportOf(WEEK);
    expect(week.from).toBe("2026-12-07");
    expect(week.includesOpenDay).toBe(true);
    expect(week.exceptions.map((row) => [row.kind, row.id])).toEqual([
      ["folio_reversal", ids.nightReversal],
      ["cash_difference", ids.closedShort],
      ["manual_payment", ids.folioManual],
      ["folio_reversal", ids.movedReversal],
      ["folio_reversal", ids.chargeReversal],
      ["void", ids.voidedWithDiscount],
      ["void", ids.voided],
      ["overpayment", ids.overpayment],
      ["manual_payment", ids.typedCard],
      ["manual_payment", ids.manual],
      ["rejected_round", ids.rejection],
      ["discount", ids.discountC],
      ["comp", ids.comp],
      ["discount", ids.discountA],
    ]);
    expect(week.nextCursor).toBeNull();
    expect(week.totals).toEqual([
      { kind: "discount", count: 2, amount: 5_000 },
      { kind: "comp", count: 1, amount: 10_000 },
      { kind: "void", count: 2, amount: 125_000 },
      { kind: "rejected_round", count: 1, amount: 0 },
      { kind: "manual_payment", count: 3, amount: 61_000 },
      { kind: "overpayment", count: 1, amount: 2_500 },
      { kind: "cash_difference", count: 1, amount: -15_000 },
      { kind: "folio_reversal", count: 3, amount: 185_000 },
    ]);
  });

  it("has nothing on dates with none, and no open day outside the range", async () => {
    const empty = await reportOf("from=2027-01-01&to=2027-01-07");
    expect(empty.exceptions).toEqual([]);
    expect(empty.includesOpenDay).toBe(false);
    expect(empty.totals.every((total) => total.count === 0 && total.amount === 0)).toBe(true);
  });
});

describe("discounts, comps and voids (task 5.1)", () => {
  it("lists each discount with who gave it, the amount, the reason and who approved one that waited", async () => {
    const discounts = await reportOf(`${WEEK}&kinds=discount`);
    expect(discounts.exceptions.map((row) => row.id)).toEqual([ids.discountC, ids.discountA]);
    expect(discounts.totals).toEqual([{ kind: "discount", count: 2, amount: 5_000 }]);
    expect(find(discounts.exceptions, ids.discountA)).toMatchObject({
      date: "2026-12-10",
      at: at("2026-12-10", "10:05").toISOString(),
      staff: person(waiter),
      amount: 4_000,
      reason: "Regular guest",
      label: "Abebe",
      billId: ids.billA,
      folioId: null,
      item: null,
      approvedBy: { id: admin.id, name: "exceptions-boss" },
    });
    // Applied at once, within the limit: nobody approved it.
    expect(find(discounts.exceptions, ids.discountC)).toMatchObject({
      at: at("2026-12-10", "11:00").toISOString(),
      approvedBy: null,
      label: '=HYPERLINK("x")',
    });
  });

  it("lists a comp with its line's item", async () => {
    const comps = await reportOf(`${WEEK}&kinds=comp`);
    expect(comps.exceptions).toHaveLength(1);
    expect(comps.exceptions[0]).toMatchObject({
      id: ids.comp,
      kind: "comp",
      item: "Coffee",
      amount: 10_000,
      reason: "Cold coffee",
      approvedBy: null,
    });
  });

  it("leaves out adjustments on open bills, waiting ones and declined ones", async () => {
    const { exceptions } = await reportOf(`${WEEK}&kinds=discount,comp`);
    const listed = exceptions.map((row) => row.id);
    for (const id of [ids.openBillDiscount, ids.waiting, ids.declined]) {
      expect(listed).not.toContain(id);
    }
  });

  it("lists a void with admin, its approved and served lines less its adjustments, and the reason", async () => {
    const { exceptions } = await reportOf(`${WEEK}&kinds=void`);
    expect(find(exceptions, ids.voided)).toMatchObject({
      kind: "void",
      date: "2026-12-10",
      at: at("2026-12-10", "15:00").toISOString(),
      staff: { id: admin.id },
      amount: 80_000,
      reason: "Wrong order",
      label: "Voided",
      owner: person(waiter),
    });
    expect(find(exceptions, ids.voidedWithDiscount)).toMatchObject({ amount: 45_000 });
  });

  it("lists no void for a bill left without ordering", async () => {
    const { exceptions } = await reportOf(`${WEEK}&kinds=void`);
    expect(exceptions.map((row) => row.id)).not.toContain(ids.leftWithoutOrdering);
    expect(exceptions).toHaveLength(2);
  });
});

describe("rejected rounds, payments, cash differences and folio reversals (task 5.2)", () => {
  it("lists a rejection with the cashier, the reason, the note, the round and the bill", async () => {
    const { exceptions } = await reportOf(`${WEEK}&kinds=rejected_round`);
    expect(exceptions).toEqual([
      expect.objectContaining({
        id: ids.rejection,
        kind: "rejected_round",
        date: "2026-12-10",
        staff: person(cashier),
        amount: null,
        reason: "Item unavailable",
        note: "Out of juice",
        roundNumber: 2,
        label: "Rejected tab",
        owner: person(waiter),
      }),
    ]);
  });

  it("lists manual payments with their method, reference, reason and staff member", async () => {
    const { exceptions } = await reportOf(`${WEEK}&kinds=manual_payment`);
    expect(exceptions.map((row) => row.id)).toEqual([ids.folioManual, ids.typedCard, ids.manual]);
    expect(find(exceptions, ids.manual)).toMatchObject({
      staff: person(cashier),
      amount: 32_000,
      method: "telebirr",
      reference: "TB-123",
      reason: "Provider down",
      label: "Abebe",
      reviewedBy: null,
      reviewedAt: null,
    });
    // A card typed by hand with a reason is a manual payment; one read by the terminal is not.
    expect(find(exceptions, ids.typedCard)).toMatchObject({
      method: "card",
      reference: "POS-9",
      reason: "Terminal offline, card typed",
    });
    expect(find(exceptions, ids.plainCard)).toBeUndefined();
  });

  it("dates a payment at 01:00 by the day that was open, and names the folio", async () => {
    const { exceptions } = await reportOf(`${WEEK}&kinds=manual_payment`);
    expect(find(exceptions, ids.folioManual)).toMatchObject({
      date: "2026-12-10",
      at: at("2026-12-11", "01:00").toISOString(),
      staff: person(desk),
      billId: null,
      folioId: stays.first.folio,
      label: `Room ${stays.first.room} · Sara Tesfaye`,
      method: "cbe_birr",
    });
    const eleventh = await reportOf("from=2026-12-11&to=2026-12-11&kinds=manual_payment");
    expect(eleventh.exceptions).toEqual([]);
  });

  it("lists an overpayment with its review", async () => {
    const { exceptions } = await reportOf(`${WEEK}&kinds=overpayment`);
    expect(exceptions).toEqual([
      expect.objectContaining({
        id: ids.overpayment,
        amount: 2_500,
        method: "telebirr",
        reference: "TB-LATE",
        reviewedBy: { id: admin.id, name: "exceptions-boss" },
        reviewedAt: at("2026-12-10", "18:00").toISOString(),
      }),
    ]);
  });

  it("lists a day closed short, signed, with who closed it and the note; not one closed even", async () => {
    const { exceptions } = await reportOf(`${WEEK}&kinds=cash_difference`);
    expect(exceptions).toEqual([
      expect.objectContaining({
        id: ids.closedShort,
        date: "2026-12-10",
        at: at("2026-12-11", "02:00").toISOString(),
        staff: person(cashier),
        amount: -15_000,
        reason: "Change given twice",
        expectedCash: 200_000,
        countedCash: 185_000,
        label: null,
      }),
    ]);
    expect(find(exceptions, ids.closedEven)).toBeUndefined();
  });

  it("lists folio reversals with front desk, the amount, the reason, the line and the room moved to", async () => {
    const { exceptions } = await reportOf(`${WEEK}&kinds=folio_reversal`);
    expect(find(exceptions, ids.chargeReversal)).toMatchObject({
      date: "2026-12-10",
      staff: person(desk),
      amount: 95_000,
      reason: "Wrong guest",
      folioId: stays.first.folio,
      label: `Room ${stays.first.room} · Sara Tesfaye`,
      reversedKind: "room_charge",
      movedTo: null,
    });
    expect(find(exceptions, ids.movedReversal)).toMatchObject({
      amount: 40_000,
      reversedKind: "room_charge",
      movedTo: stays.second.room,
    });
    // No business day on the line: the local date of `postedAt` (D3).
    expect(find(exceptions, ids.nightReversal)).toMatchObject({
      date: "2026-12-13",
      amount: 50_000,
      reason: "Guest left early",
      reversedKind: "night",
      label: `Room ${stays.second.room} · Yonas Alemu`,
    });
  });
});

describe("filters, totals and paging (task 5.3)", () => {
  const NOVEMBER = "from=2026-11-01&to=2026-11-30";

  it("pages 120 exceptions in three pages, none twice and none missed, with the same totals", async () => {
    const pages: ExceptionsReport[] = [];
    let cursor: string | null = null;
    do {
      const query: string = cursor ? `${NOVEMBER}&cursor=${cursor}` : NOVEMBER;
      const page = await reportOf(query);
      pages.push(page);
      cursor = page.nextCursor;
    } while (cursor !== null && pages.length < 5);
    expect(pages.map((page) => page.exceptions.length)).toEqual([50, 50, 20]);
    const listed = pages.flatMap((page) => page.exceptions.map((row) => row.id));
    expect(new Set(listed).size).toBe(120);
    expect([...listed].sort()).toEqual([...novemberIds].sort());
    // At one instant, the discounts come before the manual payments.
    expect(pages[0]!.exceptions.slice(0, 20).every((row) => row.kind === "discount")).toBe(true);
    for (const page of pages) {
      expect(page.totals.filter((total) => total.count > 0)).toEqual([
        { kind: "discount", count: 20, amount: 2_000 },
        { kind: "manual_payment", count: 100, amount: 2_000_000 },
      ]);
    }
    expect(pages[0]!.includesOpenDay).toBe(false);
  });

  it("keeps only the staff member's rows, with their totals", async () => {
    const byWaiter = await reportOf(`${WEEK}&staffId=${waiter.id}`);
    expect(new Set(byWaiter.exceptions.map((row) => row.kind))).toEqual(
      new Set(["discount", "comp"]),
    );
    expect(byWaiter.exceptions.every((row) => row.staff?.id === waiter.id)).toBe(true);
    const byDesk = await reportOf(`${WEEK}&staffId=${desk.id}&kinds=folio_reversal,discount`);
    expect(byDesk.exceptions.map((row) => row.kind)).toEqual([
      "folio_reversal",
      "folio_reversal",
      "folio_reversal",
    ]);
    expect(byDesk.totals).toEqual([
      { kind: "discount", count: 0, amount: 0 },
      { kind: "folio_reversal", count: 3, amount: 185_000 },
    ]);
  });

  it("refuses a cursor from another list, or a broken one, on `cursor`", async () => {
    const foreign = encodeCursor("audit", { at: new Date(), id: "12" });
    for (const cursor of [foreign, "not-a-cursor", "eyJsIjoiZXhjZXB0aW9ucyJ9"]) {
      const response = await report(`${NOVEMBER}&cursor=${cursor}`);
      expect(response.status).toBe(422);
      expect((await errorOf(response)).details).toMatchObject({
        fields: [{ field: "cursor", messages: [REPORT_MESSAGES.badCursor] }],
      });
    }
  });

  it("refuses an unknown kind on `kinds`", async () => {
    const response = await report(`${WEEK}&kinds=discount,refund`);
    expect(response.status).toBe(422);
    expect(JSON.stringify(await errorOf(response))).toContain("kinds");
  });
});

describe("the export (task 5.4)", () => {
  const exportOf = (query: string) =>
    get(`/api/v1/reports/exceptions/export?${query}`, admin.cookie);

  it("writes one row per exception, a formula-like name as text, and records the export", async () => {
    const response = await exportOf(WEEK);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="flamingo-exceptions-2026-12-07-to-2026-12-13.csv"',
    );
    const lines = (await response.text()).replace(/^\uFEFF/, "").split("\r\n");
    expect(lines.at(-1)).toBe("");
    expect(lines[0]).toBe(
      "Date,Time,Kind,Staff member,Amount (ETB),Reason,Bill or folio,Item,Approved by,Owner,Round,Note,Method,Reference,Reviewed by,Reviewed at,Expected cash (ETB),Counted cash (ETB),Line reversed,Moved to room",
    );
    expect(lines).toHaveLength(14 + 2);
    const discount = lines.find((line) => line.includes("Birthday"))!;
    expect(discount).toContain(`"'=HYPERLINK(""x"")"`);
    expect(discount.startsWith("2026-12-10,2026-12-10T11:00:00+03:00,Discount,")).toBe(true);
    const short = lines.find((line) => line.includes("Change given twice"))!;
    expect(short).toContain(",-150.00,");
    expect(short).toContain(",2000.00,1850.00,");

    const entry = await db.auditEntry.findFirstOrThrow({
      where: { action: "report.exported", actorId: admin.id, entityId: "exceptions" },
      orderBy: { id: "desc" },
    });
    expect(entry).toMatchObject({
      entityType: "report",
      category: "security",
      after: { from: "2026-12-07", to: "2026-12-13", kinds: null, staffId: null, rows: 14 },
    });
  });

  it("takes the list's filters", async () => {
    const response = await exportOf(`${WEEK}&kinds=void&staffId=${admin.id}`);
    expect(response.status).toBe(200);
    const lines = (await response.text()).split("\r\n").filter((line) => line !== "");
    expect(lines).toHaveLength(3);
    expect(lines.slice(1).every((line) => line.split(",")[2] === "Void")).toBe(true);
  });

  it("refuses 10,001 rows on `to`, and writes 10,000", async () => {
    const exported = () =>
      db.auditEntry.count({ where: { action: "report.exported", entityId: "exceptions" } });
    const before = await exported();

    const refused = await exportOf("from=2026-10-01&to=2026-10-31");
    expect(refused.status).toBe(422);
    expect((await errorOf(refused)).details).toMatchObject({
      fields: [{ field: "to", messages: [REPORT_MESSAGES.tooManyRows] }],
    });
    expect(await exported()).toBe(before);

    const allowed = await exportOf(`from=2026-10-01&to=2026-10-31&staffId=${desk.id}`);
    expect(allowed.status).toBe(200);
    const lines = (await allowed.text()).split("\r\n").filter((line) => line !== "");
    expect(lines).toHaveLength(MAX_EXPORT_ROWS + 1);
    expect(await exported()).toBe(before + 1);
  }, 60_000);
});
