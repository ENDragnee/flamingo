import type { BillPaymentView, TableBoard } from "@waldo/contracts";
import { newId } from "@waldo/shared";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { clock } from "@/server/clock";
import { db } from "@/server/db";
import { auditEntries, signedInStaff } from "./helpers";
import { pay, payCash, paymentOf, serveRound, viewOf, type Cookies } from "./billing-helpers";
import {
  approve,
  call,
  dataOf,
  errorOf,
  listen,
  menuItem,
  openBill,
  openDay,
  openTab,
  sendRound,
} from "./service-helpers";
import { addSection, addTable } from "./venue-helpers";

/**
 * Payments on a bill (FEATURE-0402, tasks 2.1 to 2.7; bill-payment and
 * day-close specs; EPIC-04/D1, D2, D4, D10, D14) through the mounted `/api`
 * route, against a real database. The day opens on a fixed morning, so the
 * payment after midnight belongs to it.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const admin = await signedInStaff("admin", "pay-boss@example.et");
const cashier = await signedInStaff("cashier", "pay-cashier@example.et");
const waiter = await signedInStaff("waiter", "pay-waiter@example.et");
const other = await signedInStaff("waiter", "pay-other@example.et");
const bartender = await signedInStaff("bartender", "pay-bar@example.et");
const kitchen = await signedInStaff("kitchen", "pay-kitchen@example.et");

vi.spyOn(clock, "now").mockReturnValue(new Date("2026-12-26T07:00:00+03:00"));
const day = await openDay(cashier.cookie, 200_000);
vi.restoreAllMocks();

const beer = await menuItem(admin.cookie, "St. George", "bar", 12_000);
const tibs = await menuItem(admin.cookie, "Tibs", "kitchen", 45_000);
const kitfo = await menuItem(admin.cookie, "Kitfo", "kitchen", 110_000);
const mojito = await menuItem(admin.cookie, "Mojito", "bar", 69_000);
const lounge = await addSection("Lounge", admin.cookie);
const cookies: Cookies = {
  owner: waiter.cookie,
  cashier: cashier.cookie,
  bar: bartender.cookie,
  kitchen: kitchen.cookie,
};

/** A table bill of the waiter's with one round served. */
async function servedBill(label: string, lines: [string, number][] = [[beer.serveId, 2]]) {
  const table = await addTable(lounge.id, label, admin.cookie);
  const bill = await openBill(table.id, waiter.cookie);
  await serveRound(bill.id, lines, cookies);
  return { table, bill };
}
const onBoard = async (tableId: string) =>
  (await dataOf<TableBoard>(await call("GET", "/api/v1/floor", waiter.cookie))).sections
    .flatMap((section) => section.tables)
    .find((t) => t.id === tableId)!;

describe("Payment lock", () => {
  it("One ticket still preparing: payment is disabled with 'Payment unlocks once every item is served'", async () => {
    const table = await addTable(lounge.id, "L1", admin.cookie);
    const bill = await openBill(table.id, waiter.cookie);
    await serveRound(bill.id, [[beer.serveId, 1]], cookies);
    const roundId = await sendRound(bill.id, [[tibs.serveId, 1]], waiter.cookie);
    await approve(roundId, cashier.cookie);
    const [ticket] = await db.ticket.findMany({ where: { roundId } });
    await db.ticket.update({ where: { id: ticket!.id }, data: { status: "preparing" } });

    const view = await viewOf(bill.id, waiter.cookie);
    expect(view.lock).toBe("not_served");
    expect(view.parts).toEqual([]);
    // The approved lines count; nothing is due yet but the total.
    expect(view).toMatchObject({ subtotal: 57_000, total: 57_000, due: 57_000, paid: 0 });
  });

  it("a draft, pending or rejected round locks payment, and a bill with no round has nothing served", async () => {
    const table = await addTable(lounge.id, "L2", admin.cookie);
    const bill = await openBill(table.id, waiter.cookie);
    expect((await viewOf(bill.id, waiter.cookie)).lock).toBe("nothing_served");

    await serveRound(bill.id, [[beer.serveId, 1]], cookies);
    expect((await viewOf(bill.id, waiter.cookie)).lock).toBeNull();

    const added = await call("POST", `/api/v1/bills/${bill.id}/draft/items`, waiter.cookie, {
      serveId: beer.serveId,
      quantity: 1,
    });
    expect(added.status).toBe(200);
    expect((await viewOf(bill.id, waiter.cookie)).lock).toBe("not_served");

    const draft = (await db.round.findFirstOrThrow({ where: { billId: bill.id, status: "draft" } }))
      .id;
    expect((await call("POST", `/api/v1/rounds/${draft}/send`, waiter.cookie)).status).toBe(200);
    expect((await viewOf(bill.id, waiter.cookie)).lock).toBe("not_served");

    const rejected = await call("POST", `/api/v1/rounds/${draft}/reject`, cashier.cookie, {
      reason: "item_unavailable",
    });
    expect(rejected.status).toBe(200);
    const view = await viewOf(bill.id, waiter.cookie);
    expect(view.lock).toBe("not_served");
    // The part made while it was unlocked was dropped when the round was added.
    expect(view.parts).toEqual([]);
  });

  it("an unlocked bill gets one whole part holding its total, once", async () => {
    const { bill } = await servedBill("L3", [
      [beer.serveId, 2],
      [tibs.serveId, 1],
    ]);
    const view = await viewOf(bill.id, waiter.cookie);
    expect(view).toMatchObject({
      bill: { id: bill.id, label: "L3", status: "open", owner: { id: waiter.id } },
      lock: null,
      subtotal: 69_000,
      discountTotal: 0,
      total: 69_000,
      paid: 0,
      due: 69_000,
      tips: 0,
      adjustments: [],
    });
    expect(view.parts).toEqual([
      expect.objectContaining({ index: 1, mode: "whole", amountDue: 69_000, status: "due" }),
    ]);
    expect((await viewOf(bill.id, cashier.cookie)).parts.map((part) => part.id)).toEqual([
      view.parts[0]!.id,
    ]);
  });

  it("is refused to another waiter, and to kitchen staff", async () => {
    const { bill } = await servedBill("L4");
    const refused = await paymentOf(bill.id, other.cookie);
    expect(refused.status).toBe(403);
    expect((await errorOf(refused)).details).toEqual({ reason: "not_owner" });
    expect((await paymentOf(bill.id, kitchen.cookie)).status).toBe(403);
    expect((await paymentOf(newId(), cashier.cookie)).status).toBe(404);
  });
});

describe("Recording a payment", () => {
  it("Cashier closes a waiter's bill: recorded with the cashier as the taker and the owner unchanged", async () => {
    const { bill } = await servedBill("P1");
    const [part] = (await viewOf(bill.id, cashier.cookie)).parts;
    const view = await payCash(part!.id, cashier.cookie);

    expect(view.bill).toMatchObject({ status: "paid", owner: { id: waiter.id } });
    expect(view).toMatchObject({ lock: "closed", paid: 24_000, due: 0 });
    expect(view.parts[0]!.payments).toEqual([
      expect.objectContaining({
        method: "cash",
        entry: "counter",
        amount: 24_000,
        tip: 0,
        reference: null,
        takenBy: { id: cashier.id, name: expect.any(String) },
      }),
    ]);
    const row = await db.bill.findUniqueOrThrow({ where: { id: bill.id } });
    expect(row.ownerId).toBe(waiter.id);
    expect(row.closedAt).not.toBeNull();
  });

  it("Pay by Telebirr: the payment shows method Telebirr, 690 ETB, the waiter and the time", async () => {
    const { bill } = await servedBill("P2", [[mojito.serveId, 1]]);
    const [part] = (await viewOf(bill.id, waiter.cookie)).parts;
    const response = await pay(
      part!.id,
      {
        entry: "manual",
        method: "telebirr",
        reference: "TB-8812",
        reason: "Guest paid on their phone",
      },
      waiter.cookie,
    );
    expect(response.status).toBe(201);
    const [payment] = (await dataOf<BillPaymentView>(response)).parts[0]!.payments;
    expect(payment).toMatchObject({
      method: "telebirr",
      amount: 69_000,
      takenBy: { id: waiter.id },
      reference: "TB-8812",
    });
    expect(Date.parse(payment!.at)).not.toBeNaN();
  });

  it("Card without approval code: refused until the reference is entered", async () => {
    const { bill } = await servedBill("P3");
    const [part] = (await viewOf(bill.id, waiter.cookie)).parts;
    const blank = await pay(
      part!.id,
      { entry: "pos", method: "card", reference: "  " } as never,
      waiter.cookie,
    );
    expect(blank.status).toBe(422);
    const missing = await pay(part!.id, { entry: "pos", method: "card" } as never, waiter.cookie);
    expect(missing.status).toBe(422);
    expect(await db.payment.count({ where: { billPartId: part!.id } })).toBe(0);

    const card = await pay(
      part!.id,
      { entry: "pos", method: "card", reference: "APP-301" },
      waiter.cookie,
    );
    expect(card.status).toBe(201);
    expect((await dataOf<BillPaymentView>(card)).parts[0]!.payments[0]).toMatchObject({
      method: "card",
      entry: "pos",
      reference: "APP-301",
    });
  });

  it("another waiter is refused, and a part cannot be paid twice", async () => {
    const { bill } = await servedBill("P4");
    const [part] = (await viewOf(bill.id, waiter.cookie)).parts;
    const refused = await pay(part!.id, { entry: "counter", method: "cash" }, other.cookie);
    expect(refused.status).toBe(403);
    expect((await errorOf(refused)).details).toEqual({ reason: "not_owner" });
    expect((await pay(part!.id, { entry: "counter", method: "cash" }, kitchen.cookie)).status).toBe(
      403,
    );

    await payCash(part!.id, waiter.cookie);
    const again = await pay(part!.id, { entry: "counter", method: "cash" }, cashier.cookie);
    expect(again.status).toBe(409);
    expect((await errorOf(again)).details).toEqual({ reason: "closed" });
    expect((await pay(newId(), { entry: "counter", method: "cash" }, cashier.cookie)).status).toBe(
      404,
    );
  });

  it("a locked bill is refused with its reason", async () => {
    const { bill } = await servedBill("P5");
    const [part] = (await viewOf(bill.id, waiter.cookie)).parts;
    const roundId = await sendRound(bill.id, [[beer.serveId, 1]], waiter.cookie);
    expect(roundId).toBeTruthy();
    // Adding the round dropped the part: it is no longer live.
    const response = await pay(part!.id, { entry: "counter", method: "cash" }, waiter.cookie);
    expect(response.status).toBe(409);
    expect((await errorOf(response)).details).toEqual({ reason: "not_served" });
  });
});

describe("Manual fallback", () => {
  it("Provider down: a manual payment with a reference and a reason is recorded and audited as payment.manual", async () => {
    const { bill } = await servedBill("M1");
    const [part] = (await viewOf(bill.id, waiter.cookie)).parts;
    const response = await pay(
      part!.id,
      {
        entry: "manual",
        method: "cbe_birr",
        reference: "FT26360ABCD",
        reason: "Provider unreachable",
      },
      waiter.cookie,
    );
    expect(response.status).toBe(201);
    const [payment] = (await dataOf<BillPaymentView>(response)).parts[0]!.payments;
    expect(payment).toMatchObject({
      entry: "manual",
      method: "cbe_birr",
      reference: "FT26360ABCD",
      manualReason: "Provider unreachable",
      reviewedAt: null,
    });
    const entries = await auditEntries("payment.manual", waiter.id);
    expect(entries.find((entry) => entry.entityId === payment!.id)).toMatchObject({
      entityType: "payment",
      entityId: payment!.id,
      after: {
        billId: bill.id,
        method: "cbe_birr",
        amount: 24_000,
        tip: 0,
        reference: "FT26360ABCD",
        reason: "Provider unreachable",
      },
    });
  });

  it("a manual payment without a reason is refused", async () => {
    const { bill } = await servedBill("M2");
    const [part] = (await viewOf(bill.id, waiter.cookie)).parts;
    for (const reason of [undefined, " "]) {
      const response = await pay(
        part!.id,
        { entry: "manual", method: "card", reference: "X-1", reason } as never,
        waiter.cookie,
      );
      expect(response.status).toBe(422);
    }
    expect(await db.payment.count({ where: { billPartId: part!.id } })).toBe(0);
    // Routine payments are not audited.
    await payCash(part!.id, waiter.cookie);
    expect(await auditEntries("payment.recorded", waiter.id)).toEqual([]);
  });
});

describe("Tips", () => {
  it("Card payment with tip: the payment is 1,100 ETB and the 100 ETB tip, credited to the owner, is not in the paid total", async () => {
    const { bill } = await servedBill("T1", [[kitfo.serveId, 1]]);
    const [part] = (await viewOf(bill.id, cashier.cookie)).parts;
    const response = await pay(
      part!.id,
      { entry: "pos", method: "card", reference: "APP-77", tip: 10_000 },
      cashier.cookie,
    );
    expect(response.status).toBe(201);
    const view = await dataOf<BillPaymentView>(response);
    expect(view).toMatchObject({ total: 110_000, paid: 110_000, tips: 10_000, due: 0 });
    expect(view.parts[0]!.payments[0]).toMatchObject({ amount: 110_000, tip: 10_000 });

    // The owner's tips: the tips on the bills they own, whoever took them.
    const owned = await db.payment.findMany({
      where: { billPart: { bill: { ownerId: waiter.id } } },
      select: { tip: true },
    });
    expect(owned.reduce((sum, payment) => sum + payment.tip, 0)).toBe(10_000);
  });
});

describe("Closing the bill", () => {
  it("Last part paid: table 2 shows as free on the table board", async () => {
    const { table, bill } = await servedBill("2");
    expect((await onBoard(table.id)).bill).toMatchObject({ id: bill.id });
    const [part] = (await viewOf(bill.id, waiter.cookie)).parts;

    const { heard, stop } = listen(["floor", "cashier"]);
    await payCash(part!.id, waiter.cookie);
    stop();
    expect(heard).toEqual([
      ["floor", { type: "bill.changed", id: bill.id }],
      ["cashier", { type: "bill.changed", id: bill.id }],
    ]);
    // A free table is one with no open bill.
    expect((await onBoard(table.id)).bill).toBeNull();
  });

  it("Two parts, one paid: the bill stays open and takes no new round", async () => {
    const { bill } = await servedBill("F1");
    const [whole] = (await viewOf(bill.id, waiter.cookie)).parts;
    // Two parts, as a split (FEATURE-0403) makes them.
    await db.billPart.update({ where: { id: whole!.id }, data: { status: "replaced" } });
    const [first, second] = [newId(), newId()];
    await db.billPart.createMany({
      data: [
        { id: first, billId: bill.id, index: 1, mode: "even", amountDue: 12_000 },
        { id: second, billId: bill.id, index: 2, mode: "even", amountDue: 12_000 },
      ],
    });

    const view = await payCash(first, waiter.cookie);
    expect(view.bill.status).toBe("open");
    expect(view).toMatchObject({ paid: 12_000, due: 12_000 });

    const added = await call("POST", `/api/v1/bills/${bill.id}/draft/items`, waiter.cookie, {
      serveId: beer.serveId,
      quantity: 1,
    });
    expect(added.status).toBe(409);
    expect((await errorOf(added)).details).toEqual({ reason: "bill_paying" });

    const closed = await payCash(second, cashier.cookie);
    expect(closed).toMatchObject({ bill: { status: "paid" }, paid: 24_000, due: 0 });
  });

  it("a charge waiting on the part freezes the bill and blocks a typed payment", async () => {
    const { bill } = await servedBill("F2");
    const [part] = (await viewOf(bill.id, waiter.cookie)).parts;
    await db.gatewayCharge.create({
      data: {
        provider: "simulated",
        method: "telebirr",
        billPartId: part!.id,
        amount: 24_000,
        phoneMasked: "09•••••123",
        txRef: `test-${newId()}`,
        requestedById: waiter.id,
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });
    const refused = await pay(part!.id, { entry: "counter", method: "cash" }, waiter.cookie);
    expect(refused.status).toBe(409);
    expect((await errorOf(refused)).details).toEqual({ reason: "charge_pending" });
    expect((await viewOf(bill.id, waiter.cookie)).parts[0]!.pendingCharge).toMatchObject({
      method: "telebirr",
      amount: 24_000,
    });

    const added = await call("POST", `/api/v1/bills/${bill.id}/draft/items`, waiter.cookie, {
      serveId: beer.serveId,
      quantity: 1,
    });
    expect(added.status).toBe(409);
    expect((await errorOf(added)).details).toEqual({ reason: "bill_paying" });
  });

  it("a tab closes the same way", async () => {
    const tab = await openTab("Yonas", bartender.cookie);
    await serveRound(tab.id, [[beer.serveId, 1]], { ...cookies, owner: bartender.cookie });
    const [part] = (await viewOf(tab.id, bartender.cookie)).parts;
    expect((await payCash(part!.id, bartender.cookie)).bill.status).toBe("paid");
  });
});

describe("The business day", () => {
  it("Payment after midnight: a bar bill paid at 01:30 belongs to the day that started the previous morning", async () => {
    const tab = await openTab("Late", bartender.cookie);
    await serveRound(tab.id, [[beer.serveId, 1]], { ...cookies, owner: bartender.cookie });
    const [part] = (await viewOf(tab.id, bartender.cookie)).parts;

    const late = new Date("2026-12-27T01:30:00+03:00");
    vi.spyOn(clock, "now").mockReturnValue(late);
    const view = await payCash(part!.id, bartender.cookie);
    expect(view.parts[0]!.payments[0]!.at).toBe(late.toISOString());
    const payment = await db.payment.findFirstOrThrow({ where: { billPartId: part!.id } });
    expect(payment.businessDayId).toBe(day.id);
    expect(day.businessDate).toBe("2026-12-26");
  });
});

describe("Idempotency", () => {
  it("a repeated payment with the same key returns the first answer and records one payment", async () => {
    const { bill } = await servedBill("I1");
    const [part] = (await viewOf(bill.id, waiter.cookie)).parts;
    const input = { entry: "counter", method: "cash", tip: 500 } as const;
    const first = await pay(part!.id, input, waiter.cookie, `pay-${part!.id}`);
    const again = await pay(part!.id, input, waiter.cookie, `pay-${part!.id}`);
    expect([first.status, again.status]).toEqual([201, 201]);
    expect(again.headers.get("Idempotent-Replayed")).toBe("true");
    expect(await again.json()).toEqual(await first.json());
    expect(await db.payment.count({ where: { billPartId: part!.id } })).toBe(1);
  });
});
