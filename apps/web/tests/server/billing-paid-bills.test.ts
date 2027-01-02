import { PAID_BILLS_PAGE_SIZE, type BillView, type PaidBillList } from "@waldo/contracts";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { clock } from "@/server/clock";
import { db } from "@/server/db";
import { simulatedPayments } from "@/server/payments";
import { signedInStaff } from "./helpers";
import { pay, payCash, serveRound, viewOf, type Cookies } from "./billing-helpers";
import { cancelCharge, chargeOf, PHONE, startCharge, sweep } from "./charges-helpers";
import { call, dataOf, errorOf, menuItem, openBill, openDay, openTab } from "./service-helpers";
import { addSection, addTable } from "./venue-helpers";

/**
 * The list of paid bills (FEATURE-0402, task 2.9; payment-gateway spec "Look
 * up a payment"; EPIC-04/D1, amendment) through the mounted `/api` route,
 * against a real database. The tests run in order on one database.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});
afterEach(() => {
  vi.restoreAllMocks();
  simulatedPayments.setUnavailable(false);
});

const admin = await signedInStaff("admin", "paid-boss@example.et");
const cashier = await signedInStaff("cashier", "paid-cashier@example.et");
const waiter = await signedInStaff("waiter", "paid-waiter@example.et");
const bartender = await signedInStaff("bartender", "paid-bar@example.et");
const kitchen = await signedInStaff("kitchen", "paid-kitchen@example.et");
const cookies: Cookies = {
  owner: waiter.cookie,
  cashier: cashier.cookie,
  bar: bartender.cookie,
  kitchen: kitchen.cookie,
};

await openDay(cashier.cookie, 0);
const beer = await menuItem(admin.cookie, "St. George", "bar", 10_000);
const lounge = await addSection("Lounge", admin.cookie);
const table = await addTable(lounge.id, "P1", admin.cookie);

const list = (cookie: string, query: Record<string, string> = {}) =>
  call("GET", `/api/v1/paid-bills?${new URLSearchParams(query)}`, cookie);
async function listed(query: Record<string, string> = {}, cookie = cashier.cookie) {
  const response = await list(cookie, query);
  expect(response.status).toBe(200);
  return dataOf<PaidBillList>(response);
}
const found = async (q: string) => (await listed({ q })).bills.map((bill) => bill.id);

// A table bill split in two: CBE Birr by hand, then cash with a tip.
const split = await openBill(table.id, waiter.cookie);
await serveRound(split.id, [[beer.serveId, 2]], cookies);
await call("POST", `/api/v1/bills/${split.id}/split`, waiter.cookie, { mode: "even", parts: 2 });
const parts = (await viewOf(split.id, waiter.cookie)).parts;
await pay(
  parts[0]!.id,
  { entry: "manual", method: "cbe_birr", reference: "FT_26A%7", reason: "Provider down" },
  cashier.cookie,
);
await pay(parts[1]!.id, { entry: "counter", method: "cash", tip: 500 }, cashier.cookie);

// A tab paid by card, another voided, and one still open.
const tab = await openTab("Yonas", waiter.cookie);
await serveRound(tab.id, [[beer.serveId, 1]], cookies);
const [tabPart] = (await viewOf(tab.id, waiter.cookie)).parts;
await pay(tabPart!.id, { entry: "pos", method: "card", reference: "APP-9" }, cashier.cookie);
/** Paid twice, in the test of that name. */
let twice: BillView;
const voided = await openTab("Voided Yonas", waiter.cookie);
await call("POST", `/api/v1/bills/${voided.id}/void`, admin.cookie, { reason: "Opened twice" });

describe("Look up a payment", () => {
  it("lists paid bills, last paid first, with what the cashier needs to pick one", async () => {
    const open = await openTab("Open Yonas", waiter.cookie);
    for (const person of [cashier, admin]) {
      const { bills, nextCursor } = await listed({}, person.cookie);
      expect(nextCursor).toBeNull();
      // Neither the voided tab nor the open one.
      expect(bills).toEqual([
        {
          id: tab.id,
          number: tab.number,
          kind: "tab",
          label: "Yonas",
          owner: { id: waiter.id, name: expect.any(String) },
          paidAt: expect.any(String),
          paid: 10_000,
          methods: ["card"],
        },
        {
          id: split.id,
          number: split.number,
          kind: "table",
          label: "P1",
          owner: { id: waiter.id, name: expect.any(String) },
          paidAt: expect.any(String),
          // The tip is left out.
          paid: 20_000,
          methods: ["cbe_birr", "cash"],
        },
      ]);
    }
    await call("POST", `/api/v1/bills/${open.id}/void`, admin.cookie, { reason: "Test over" });
  });

  it("the bill picked opens with its reference next to the CBE Birr payment", async () => {
    const [id] = await found("P1");
    const view = await viewOf(id!, cashier.cookie);
    expect(view.bill.status).toBe("paid");
    expect(view.parts[0]!.payments).toEqual([
      expect.objectContaining({ method: "cbe_birr", reference: "FT_26A%7" }),
    ]);
  });

  it("finds by the exact number, or part of the table, tab name or reference, in any case", async () => {
    expect(await found(String(split.number))).toContain(split.id);
    expect(await found(`#${tab.number}`)).toEqual([tab.id]);
    expect(await found("p1")).toEqual([split.id]);
    expect(await found("yon")).toEqual([tab.id]);
    expect(await found("app-9")).toEqual([tab.id]);
    expect(await found("ft_26a")).toEqual([split.id]);
    expect(await found("nobody")).toEqual([]);
    expect(await found("  ")).toEqual([tab.id, split.id]);
  });

  it("takes % and _ as typed, not as wildcards", async () => {
    expect(await found("%")).toEqual([split.id]);
    expect(await found("_")).toEqual([split.id]);
    expect(await found("a%7")).toEqual([split.id]);
    expect(await found("\\")).toEqual([]);
  });

  it("finds a bill by an overpayment's reference, which its paid amount leaves out", async () => {
    twice = await openTab("Abebe", waiter.cookie);
    await serveRound(twice.id, [[beer.serveId, 1]], cookies);
    const [part] = (await viewOf(twice.id, waiter.cookie)).parts;
    const charge = await chargeOf(
      await startCharge(part!.id, { method: "telebirr", phone: PHONE.pays }, waiter.cookie),
    );
    simulatedPayments.setUnavailable(true);
    await cancelCharge(charge.id, waiter.cookie);
    simulatedPayments.setUnavailable(false);
    await payCash(part!.id, cashier.cookie);
    // Telebirr confirms after all, and the sweep finds it.
    vi.spyOn(clock, "now").mockReturnValue(new Date(Date.now() + 30_000));
    await sweep();

    const late = await db.payment.findFirstOrThrow({
      where: { billPartId: part!.id, isOverpayment: true },
    });
    const { bills } = await listed({ q: late.reference! });
    expect(bills).toEqual([
      expect.objectContaining({ id: twice.id, paid: 10_000, methods: ["cash"] }),
    ]);
  });

  it("still lists a closed day's bills", async () => {
    const closed = await call("POST", "/api/v1/day/close", cashier.cookie, {
      countedCash: 20_500,
    });
    expect(closed.status).toBe(201);
    await openDay(cashier.cookie, 0);
    expect(await found("")).toEqual([twice.id, tab.id, split.id]);
  });
});

describe("Who may read it", () => {
  it("is refused to everyone else, and to nobody signed in", async () => {
    const desk = await signedInStaff("front_desk", "paid-desk@example.et");
    const housekeeper = await signedInStaff("housekeeping", "paid-hk@example.et");
    for (const person of [waiter, bartender, kitchen, desk, housekeeper]) {
      expect((await list(person.cookie)).status).toBe(403);
    }
    expect((await list("")).status).toBe(401);
  });
});

describe("Paging", () => {
  it("gives 50 a page, each bill once though many were paid at the same moment", async () => {
    const day = await db.businessDay.findFirstOrThrow({ where: { status: "open" } });
    const closedAt = new Date("2026-01-01T20:00:00Z");
    await db.bill.createMany({
      data: Array.from({ length: PAID_BILLS_PAGE_SIZE + 5 }, (_, i) => ({
        kind: "tab" as const,
        tabName: `Batch ${i}`,
        status: "paid" as const,
        ownerId: waiter.id,
        businessDayId: day.id,
        openedAt: closedAt,
        closedAt,
      })),
    });
    const first = await listed();
    expect(first.bills).toHaveLength(PAID_BILLS_PAGE_SIZE);
    expect(first.bills.slice(0, 3).map((bill) => bill.id)).toEqual([twice.id, tab.id, split.id]);
    const second = await listed({ cursor: first.nextCursor! });
    expect(second.bills).toHaveLength(8);
    expect(second.nextCursor).toBeNull();
    const ids = [...first.bills, ...second.bills].map((bill) => bill.id);
    expect(new Set(ids).size).toBe(PAID_BILLS_PAGE_SIZE + 8);

    // The search goes along with the cursor.
    const batch = await listed({ q: "batch" });
    expect(batch.bills).toHaveLength(PAID_BILLS_PAGE_SIZE);
    expect((await listed({ q: "batch", cursor: batch.nextCursor! })).bills).toHaveLength(5);
  });

  it("refuses a cursor it did not give, and a search that is too long", async () => {
    const otherList = Buffer.from(JSON.stringify({ k: "closed-days", n: 1 })).toString("base64url");
    for (const cursor of ["nonsense", "", otherList]) {
      const refused = await list(cashier.cookie, { cursor });
      expect(refused.status).toBe(422);
      expect((await errorOf(refused)).details).toMatchObject({ fields: [{ field: "cursor" }] });
    }
    expect((await list(cashier.cookie, { q: "x".repeat(101) })).status).toBe(422);
  });
});
