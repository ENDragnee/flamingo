import type { PaymentReviewEntry } from "@waldo/contracts";
import { afterAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { auditEntries, signedInStaff } from "./helpers";
import { pay, payCash, serveRound, viewOf, type Cookies } from "./billing-helpers";
import { call, dataOf, menuItem, openBill, openDay } from "./service-helpers";
import { addSection, addTable } from "./venue-helpers";

/**
 * The review list (FEATURE-0410, task 10.8; payment-gateway spec "Provider
 * down"; EPIC-04/D10) through the mounted `/api` route, against a real
 * database.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "rv-boss@example.et");
const cashier = await signedInStaff("cashier", "rv-cashier@example.et");
const waiter = await signedInStaff("waiter", "rv-waiter@example.et");
const bartender = await signedInStaff("bartender", "rv-bar@example.et");
const kitchen = await signedInStaff("kitchen", "rv-kitchen@example.et");

await openDay(cashier.cookie, 0);
const tibs = await menuItem(admin.cookie, "Tibs", "kitchen", 45_000);
const terrace = await addSection("Terrace", admin.cookie);
const cookies: Cookies = {
  owner: waiter.cookie,
  cashier: cashier.cookie,
  bar: bartender.cookie,
  kitchen: kitchen.cookie,
};

async function servedPart(label: string) {
  const table = await addTable(terrace.id, label, admin.cookie);
  const bill = await openBill(table.id, waiter.cookie);
  await serveRound(bill.id, [[tibs.serveId, 1]], cookies);
  const [part] = (await viewOf(bill.id, waiter.cookie)).parts;
  return { bill, part: part! };
}

const list = async (cookie = admin.cookie) => {
  const response = await call("GET", "/api/v1/payments/review", cookie);
  expect(response.status).toBe(200);
  return dataOf<PaymentReviewEntry[]>(response);
};
const review = (id: string, cookie = admin.cookie) =>
  call("POST", `/api/v1/payments/${id}/review`, cookie);

describe("Provider down", () => {
  it("a Telebirr payment by hand is paid, marked Manual and on admin's review list", async () => {
    const { bill, part } = await servedPart("V1");
    const response = await pay(
      part.id,
      {
        entry: "manual",
        method: "telebirr",
        reference: "TB-55120",
        reason: "Telebirr push did not reach the guest",
      },
      waiter.cookie,
    );
    expect(response.status).toBe(201);
    expect((await viewOf(bill.id, waiter.cookie)).bill.status).toBe("paid");

    const entries = await list();
    expect(entries).toEqual([
      {
        flag: "manual",
        bill: { id: bill.id, number: expect.any(Number), label: "V1" },
        payment: expect.objectContaining({
          method: "telebirr",
          entry: "manual",
          amount: 45_000,
          reference: "TB-55120",
          manualReason: "Telebirr push did not reach the guest",
          takenBy: { id: waiter.id, name: expect.any(String) },
          reviewedAt: null,
        }),
      },
    ]);
  });

  it("only admin sees the list and reviews", async () => {
    expect((await call("GET", "/api/v1/payments/review", cashier.cookie)).status).toBe(403);
    const [entry] = await list();
    expect((await review(entry!.payment.id, cashier.cookie)).status).toBe(403);
  });

  it("a reviewed payment leaves the list, once, audited", async () => {
    const [entry] = await list();
    const response = await review(entry!.payment.id);
    expect(response.status).toBe(200);
    expect(await dataOf<PaymentReviewEntry>(response)).toMatchObject({
      flag: "manual",
      payment: { id: entry!.payment.id, reviewedBy: { id: admin.id } },
    });
    expect(await list()).toEqual([]);
    expect((await review(entry!.payment.id)).status).toBe(409);
    const [audited] = await auditEntries("payment.reviewed", admin.id);
    expect(audited).toMatchObject({ entityType: "payment", entityId: entry!.payment.id });
  });

  it("a cash payment is not on the list and cannot be reviewed", async () => {
    const { part } = await servedPart("V2");
    await payCash(part.id, waiter.cookie);
    const cash = await db.payment.findFirstOrThrow({ where: { billPartId: part.id } });
    expect(await list()).toEqual([]);
    expect((await review(cash.id)).status).toBe(404);
    expect((await review("not-a-payment")).status).toBe(404);
  });
});
