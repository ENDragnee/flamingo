import type { BillPaymentView, SplitBill } from "@waldo/contracts";
import { newId } from "@waldo/shared";
import { afterAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { signedInStaff } from "./helpers";
import { payCash, serveRound, viewOf, type Cookies } from "./billing-helpers";
import { call, dataOf, errorOf, listen, menuItem, openBill, openDay } from "./service-helpers";
import { addSection, addTable } from "./venue-helpers";

/**
 * Split bills (FEATURE-0403, tasks 3.1 to 3.3; bill-payment spec; EPIC-04/D3)
 * through the mounted `/api` route, against a real database.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "split-boss@example.et");
const cashier = await signedInStaff("cashier", "split-cashier@example.et");
const waiter = await signedInStaff("waiter", "split-waiter@example.et");
const other = await signedInStaff("waiter", "split-other@example.et");
const bartender = await signedInStaff("bartender", "split-bar@example.et");
const kitchen = await signedInStaff("kitchen", "split-kitchen@example.et");
await openDay(cashier.cookie);

const platter = await menuItem(admin.cookie, "Platter", "kitchen", 100_000);
const mojito = await menuItem(admin.cookie, "Mojito", "bar", 25_000);
const tiramisu = await menuItem(admin.cookie, "Tiramisu", "kitchen", 30_000);
const garden = await addSection("Garden", admin.cookie);
const cookies: Cookies = {
  owner: waiter.cookie,
  cashier: cashier.cookie,
  bar: bartender.cookie,
  kitchen: kitchen.cookie,
};

async function servedBill(label: string, lines: [string, number][]) {
  const table = await addTable(garden.id, label, admin.cookie);
  const bill = await openBill(table.id, waiter.cookie);
  await serveRound(bill.id, lines, cookies);
  return bill;
}
const split = (billId: string, input: SplitBill, cookie = waiter.cookie, key?: string) =>
  call("POST", `/api/v1/bills/${billId}/split`, cookie, input, key);
async function splitOk(billId: string, input: SplitBill, cookie = waiter.cookie) {
  const response = await split(billId, input, cookie);
  expect(response.status).toBe(200);
  return dataOf<BillPaymentView>(response);
}
const linesOf = async (billId: string) =>
  db.roundItem.findMany({ where: { round: { billId } }, orderBy: { id: "asc" } });

describe("Even split", () => {
  it("Three ways: a 1,000 ETB bill is 333.34, 333.33 and 333.33 ETB", async () => {
    const bill = await servedBill("E1", [[platter.serveId, 1]]);
    const { heard, stop } = listen(["floor", "cashier"]);
    const view = await splitOk(bill.id, { mode: "even", parts: 3 });
    stop();
    expect(view.parts.map((part) => [part.index, part.mode, part.amountDue, part.status])).toEqual([
      [1, "even", 33_334, "due"],
      [2, "even", 33_333, "due"],
      [3, "even", 33_333, "due"],
    ]);
    expect(view).toMatchObject({ total: 100_000, due: 100_000 });
    expect(heard).toEqual([
      ["floor", { type: "bill.changed", id: bill.id }],
      ["cashier", { type: "bill.changed", id: bill.id }],
    ]);
  });

  it("1 and 21 parts are refused", async () => {
    const bill = await servedBill("E2", [[platter.serveId, 1]]);
    for (const parts of [1, 21]) {
      const response = await split(bill.id, { mode: "even", parts });
      expect(response.status).toBe(422);
    }
    expect((await splitOk(bill.id, { mode: "even", parts: 20 })).parts).toHaveLength(20);
  });

  it("is refused to another waiter and on a locked bill", async () => {
    const bill = await servedBill("E3", [[platter.serveId, 1]]);
    const refused = await split(bill.id, { mode: "even", parts: 2 }, other.cookie);
    expect(refused.status).toBe(403);
    expect((await errorOf(refused)).details).toEqual({ reason: "not_owner" });
    expect((await splitOk(bill.id, { mode: "even", parts: 2 }, cashier.cookie)).parts).toHaveLength(
      2,
    );

    const table = await addTable(garden.id, "E4", admin.cookie);
    const empty = await openBill(table.id, waiter.cookie);
    const locked = await split(empty.id, { mode: "even", parts: 2 });
    expect(locked.status).toBe(409);
    expect((await errorOf(locked)).details).toEqual({ reason: "nothing_served" });
  });
});

describe("Split by item", () => {
  it("Item left unassigned: payment is blocked until the Mojito is in a part", async () => {
    const bill = await servedBill("B1", [
      [mojito.serveId, 2],
      [tiramisu.serveId, 1],
    ]);
    const before = await viewOf(bill.id, waiter.cookie);
    const [drinks, cake] = await linesOf(bill.id);
    const response = await split(bill.id, {
      mode: "by_item",
      parts: [
        { lines: [{ roundItemId: drinks!.id, quantity: 1 }] },
        { lines: [{ roundItemId: cake!.id, quantity: 1 }] },
      ],
    });
    expect(response.status).toBe(422);
    const error = await errorOf(response);
    expect(error.details).toMatchObject({
      unassigned: [{ roundItemId: drinks!.id, quantity: 2, assigned: 1 }],
      overAssigned: [],
      fields: [{ field: "parts", messages: ["Mojito: 1 of 2 in no part"] }],
    });
    // Nothing changed: the bill keeps its whole part.
    expect((await viewOf(bill.id, waiter.cookie)).parts.map((part) => part.id)).toEqual(
      before.parts.map((part) => part.id),
    );

    const over = await split(bill.id, {
      mode: "by_item",
      parts: [
        { lines: [{ roundItemId: drinks!.id, quantity: 2 }] },
        {
          lines: [
            { roundItemId: drinks!.id, quantity: 1 },
            { roundItemId: cake!.id, quantity: 1 },
          ],
        },
      ],
    });
    expect(over.status).toBe(422);
    expect((await errorOf(over)).details).toMatchObject({
      overAssigned: [{ roundItemId: drinks!.id, quantity: 2, assigned: 3 }],
    });

    const view = await splitOk(bill.id, {
      mode: "by_item",
      parts: [
        { lines: [{ roundItemId: drinks!.id, quantity: 1 }] },
        {
          lines: [
            { roundItemId: drinks!.id, quantity: 1 },
            { roundItemId: cake!.id, quantity: 1 },
          ],
        },
      ],
    });
    expect(view.parts.map((part) => [part.mode, part.amountDue])).toEqual([
      ["by_item", 25_000],
      ["by_item", 55_000],
    ]);
    expect(view.parts[1]!.lines).toEqual(
      expect.arrayContaining([
        { roundItemId: drinks!.id, quantity: 1 },
        { roundItemId: cake!.id, quantity: 1 },
      ]),
    );
  });

  it("the parts add up to the bill total with an item and a bill discount", async () => {
    const bill = await servedBill("B2", [
      [mojito.serveId, 3],
      [tiramisu.serveId, 1],
    ]);
    const [drinks, cake] = await linesOf(bill.id);
    // 10% off the Mojitos and 10.01 ETB off the bill, as FEATURE-0404 applies them.
    await db.adjustment.createMany({
      data: [
        {
          id: newId(),
          billId: bill.id,
          roundItemId: drinks!.id,
          kind: "discount_percent",
          value: 1_000,
          amount: 0,
          reason: "Regulars",
          status: "applied",
          requestedById: waiter.id,
        },
        {
          id: newId(),
          billId: bill.id,
          kind: "discount_amount",
          value: 1_001,
          amount: 0,
          reason: "Late order",
          status: "applied",
          requestedById: waiter.id,
        },
      ],
    });
    const view = await splitOk(bill.id, {
      mode: "by_item",
      parts: [
        { lines: [{ roundItemId: drinks!.id, quantity: 1 }] },
        { lines: [{ roundItemId: drinks!.id, quantity: 2 }] },
        { lines: [{ roundItemId: cake!.id, quantity: 1 }] },
      ],
    });
    // 75,000 − 7,500 = 67,500 for the Mojitos; 97,500 − 1,001 = 96,499 in all.
    expect(view).toMatchObject({ subtotal: 105_000, discountTotal: 8_501, total: 96_499 });
    const amounts = view.parts.map((part) => part.amountDue);
    expect(amounts.reduce((sum, amount) => sum + amount, 0)).toBe(96_499);
    expect(amounts).toEqual([22_269, 44_538, 29_692]);
    // Making parts writes the computed amounts back (D3).
    const stored = await db.adjustment.findMany({
      where: { billId: bill.id },
      orderBy: { id: "asc" },
    });
    expect(stored.map((adjustment) => adjustment.amount)).toEqual([7_500, 1_001]);
  });
});

describe("Paying parts and replacing a split", () => {
  it("Two of three parts paid: the bill stays open showing one part due", async () => {
    const bill = await servedBill("R1", [[platter.serveId, 1]]);
    const view = await splitOk(bill.id, { mode: "even", parts: 3 });
    await payCash(view.parts[0]!.id, waiter.cookie);
    const after = await payCash(view.parts[1]!.id, cashier.cookie);
    expect(after.bill.status).toBe("open");
    expect(after).toMatchObject({ paid: 66_667, due: 33_333 });
    expect(after.parts.map((part) => part.status)).toEqual(["paid", "paid", "due"]);
    expect((await payCash(view.parts[2]!.id, waiter.cookie)).bill.status).toBe("paid");
  });

  it("a split replaces the old parts while none is paid, and is refused after a paid part", async () => {
    const bill = await servedBill("R2", [[platter.serveId, 1]]);
    const whole = (await viewOf(bill.id, waiter.cookie)).parts[0]!;
    const three = await splitOk(bill.id, { mode: "even", parts: 3 });
    const two = await splitOk(bill.id, { mode: "even", parts: 2 });
    expect(two.parts.map((part) => part.index)).toEqual([1, 2]);
    const statuses = await db.billPart.findMany({
      where: { billId: bill.id },
      select: { id: true, status: true },
    });
    const replaced = statuses.filter((part) => part.status === "replaced").map((part) => part.id);
    expect(replaced.sort()).toEqual([whole.id, ...three.parts.map((part) => part.id)].sort());

    const back = await splitOk(bill.id, { mode: "whole" });
    expect(back.parts.map((part) => [part.mode, part.amountDue])).toEqual([["whole", 100_000]]);
    const halves = await splitOk(bill.id, { mode: "even", parts: 2 });

    await payCash(halves.parts[0]!.id, waiter.cookie);
    const refused = await split(bill.id, { mode: "even", parts: 3 });
    expect(refused.status).toBe(409);
    expect((await errorOf(refused)).details).toEqual({ reason: "bill_paying" });
  });

  it("is refused while a charge waits on a part", async () => {
    const bill = await servedBill("R3", [[platter.serveId, 1]]);
    const [part] = (await viewOf(bill.id, waiter.cookie)).parts;
    await db.gatewayCharge.create({
      data: {
        provider: "simulated",
        method: "telebirr",
        billPartId: part!.id,
        amount: 100_000,
        phoneMasked: "09•••••123",
        txRef: `test-${newId()}`,
        requestedById: waiter.id,
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });
    const refused = await split(bill.id, { mode: "even", parts: 2 });
    expect(refused.status).toBe(409);
    expect((await errorOf(refused)).details).toEqual({ reason: "charge_pending" });
  });

  it("a repeated split with the same key replays the first answer", async () => {
    const bill = await servedBill("R4", [[platter.serveId, 1]]);
    const first = await split(
      bill.id,
      { mode: "even", parts: 2 },
      waiter.cookie,
      `split-${bill.id}`,
    );
    const again = await split(
      bill.id,
      { mode: "even", parts: 2 },
      waiter.cookie,
      `split-${bill.id}`,
    );
    expect(again.headers.get("Idempotent-Replayed")).toBe("true");
    expect(await again.json()).toEqual(await first.json());
    expect(await db.billPart.count({ where: { billId: bill.id } })).toBe(2);
  });
});
