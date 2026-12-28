import type {
  BillPaymentView,
  DayClosePreview,
  PaymentReviewEntry,
  PaymentSettingsView,
} from "@waldo/contracts";
import { hashPassword } from "@waldo/auth/server";
import { newId } from "@waldo/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { seedDemoData } from "../../scripts/demo-data";
import { DEMO_PROVIDER_METHODS, seedDemoPayments } from "../../scripts/demo-payments";
import { DEMO_PASSWORD, seedDemoService } from "../../scripts/demo-service";
import { get, signedInStaff, signIn } from "./helpers";

/**
 * `pnpm db:seed`'s payment data (FEATURE-0412, task 12.1): the `simulated`
 * provider for Telebirr, CBE Birr and Card, and the demo day's paid, split
 * and discounted bills, read back through the billing and day-close routes.
 */

afterAll(async () => {
  await audit.shutdown();
});

const NOW = new Date("2026-12-26T19:30:00.000Z");
const options = { generateId: newId, now: NOW };

const none = {
  providers: 0,
  bills: 0,
  rounds: 0,
  tickets: 0,
  adjustments: 0,
  parts: 0,
  charges: 0,
  payments: 0,
  notifications: 0,
};

async function counts() {
  return {
    providers: await db.paymentMethodProvider.count(),
    bills: await db.bill.count(),
    rounds: await db.round.count(),
    tickets: await db.ticket.count(),
    adjustments: await db.adjustment.count(),
    parts: await db.billPart.count(),
    charges: await db.gatewayCharge.count(),
    payments: await db.payment.count(),
    notifications: await db.notification.count(),
  };
}

/** A route's data for a signed-in account. */
async function read<T>(cookie: string, path: string): Promise<T> {
  const response = await get(path, cookie);
  expect(response.status).toBe(200);
  return ((await response.json()) as { data: T }).data;
}

const billOn = (label: string) =>
  db.bill.findFirstOrThrow({ where: { table: { label } }, select: { id: true } });

// Admin approves discounts, so the waiting one notifies them (EPIC-04/D5).
const admin = await signedInStaff("admin", "seed-boss@example.et");
let cashier: string;

beforeAll(async () => {
  await seedDemoData(db);
});

describe("seedDemoPayments", () => {
  it("adds only the providers on a database with no demo day", async () => {
    expect(await seedDemoPayments(db, options)).toEqual({ ...none, providers: 3 });
    expect(await db.bill.count()).toBe(0);
    const rows = await db.paymentMethodProvider.findMany({ orderBy: { method: "asc" } });
    expect(rows.map(({ method, provider }) => [method, provider]).sort()).toEqual(
      [...DEMO_PROVIDER_METHODS].sort().map((method) => [method, "simulated"]),
    );
  });

  it("adds the demo day's payment bills, and a second run adds nothing", async () => {
    await seedDemoService(db, { hashPassword, generateId: newId, now: NOW });
    const before = await counts();

    const first = {
      providers: 0,
      bills: 5,
      rounds: 5,
      tickets: 10,
      adjustments: 3,
      parts: 6,
      charges: 1,
      payments: 3,
      notifications: 1,
    };
    expect(await seedDemoPayments(db, options)).toEqual(first);
    const after = await counts();
    for (const [kind, count] of Object.entries(first)) {
      expect(after[kind as keyof typeof after]).toBe(before[kind as keyof typeof before] + count);
    }

    expect(await seedDemoPayments(db, options)).toEqual(none);
    expect(await counts()).toEqual(after);

    const { cookie, status } = await signIn("dawit@demo.flamingo.test", DEMO_PASSWORD);
    expect(status).toBe(200);
    cashier = cookie;
  });

  it("never changes a provider admin has set", async () => {
    await db.paymentMethodProvider.update({
      where: { method: "card" },
      data: { provider: "yagoutpay" },
    });
    expect(await seedDemoPayments(db, options)).toEqual(none);
    expect(
      (await db.paymentMethodProvider.findUniqueOrThrow({ where: { method: "card" } })).provider,
    ).toBe("yagoutpay");
    await db.paymentMethodProvider.update({
      where: { method: "card" },
      data: { provider: "simulated" },
    });
  });

  it("pays L3 in full in cash with a tip, closing the bill", async () => {
    const view = await read<BillPaymentView>(
      cashier,
      `/api/v1/bills/${(await billOn("L3")).id}/payment`,
    );
    expect(view.bill.status).toBe("paid");
    expect(view).toMatchObject({ total: 132_000, paid: 132_000, due: 0, tips: 10_000 });
    expect(view.parts).toHaveLength(1);
    expect(view.parts[0]!.payments).toMatchObject([
      { method: "cash", entry: "counter", amount: 132_000, tip: 10_000 },
    ]);
    expect(await db.bill.count({ where: { table: { label: "L3" }, status: "open" } })).toBe(0);
  });

  it("splits L5 evenly, part 1 paid by Telebirr through the simulated provider", async () => {
    const view = await read<BillPaymentView>(
      cashier,
      `/api/v1/bills/${(await billOn("L5")).id}/payment`,
    );
    expect(view.bill.status).toBe("open");
    expect(view.parts.map(({ mode, amountDue, status }) => [mode, amountDue, status])).toEqual([
      ["even", 91_000, "paid"],
      ["even", 91_000, "due"],
    ]);
    expect(view).toMatchObject({ paid: 91_000, due: 91_000, tips: 5_000 });
    const [payment] = view.parts[0]!.payments;
    expect(payment).toMatchObject({ method: "telebirr", entry: "gateway", tip: 5_000 });

    const charge = await db.gatewayCharge.findFirstOrThrow({ include: { payment: true } });
    expect(charge).toMatchObject({
      provider: "simulated",
      method: "telebirr",
      status: "succeeded",
      amount: 96_000,
      tip: 5_000,
      billPartId: view.parts[0]!.id,
    });
    expect(charge.providerRef).toMatch(/^SIM-DEMO-/);
    expect(charge.payment?.reference).toBe(charge.providerRef);
  });

  it("splits T1 by item, part 1 paid by hand and on admin's review list", async () => {
    const view = await read<BillPaymentView>(
      cashier,
      `/api/v1/bills/${(await billOn("T1")).id}/payment`,
    );
    expect(view.parts.map(({ mode, status }) => [mode, status])).toEqual([
      ["by_item", "paid"],
      ["by_item", "due"],
    ]);
    expect(view.parts[0]!.amountDue + view.parts[1]!.amountDue).toBe(view.total);
    expect(view.parts.every((part) => part.lines.length === 2)).toBe(true);

    const review = await read<PaymentReviewEntry[]>(admin.cookie, "/api/v1/payments/review");
    expect(review).toHaveLength(1);
    expect(review[0]).toMatchObject({
      flag: "manual",
      bill: { id: view.bill.id },
      payment: { method: "cbe_birr", entry: "manual", reference: "FT26361DEMO7" },
    });
    expect(review[0]!.payment.manualReason).toBeTruthy();
  });

  it("applies a comp and a discount on V1 with their reasons, the bill still due", async () => {
    const view = await read<BillPaymentView>(
      cashier,
      `/api/v1/bills/${(await billOn("V1")).id}/payment`,
    );
    expect(view.lock).toBeNull();
    expect(
      view.adjustments.map(({ kind, amount, status, reason }) => [kind, amount, status, reason]),
    ).toEqual([
      ["comp", 7_000, "applied", "The macchiato came out cold"],
      ["discount_percent", 10_300, "applied", "Regular guest"],
    ]);
    expect(view).toMatchObject({ subtotal: 110_000, discountTotal: 17_300, total: 92_700 });
    expect(view.parts.map(({ mode, amountDue, status }) => [mode, amountDue, status])).toEqual([
      ["whole", 92_700, "due"],
    ]);
    // The stored amounts are the ones the parts were made at (D3).
    const stored = await db.adjustment.findMany({
      where: { billId: view.bill.id },
      orderBy: { requestedAt: "asc" },
    });
    expect(stored.map((adjustment) => adjustment.amount)).toEqual([7_000, 10_300]);
  });

  it("keeps B1's discount above the limit waiting for admin, payment locked", async () => {
    const { id } = await billOn("B1");
    const view = await read<BillPaymentView>(cashier, `/api/v1/bills/${id}/payment`);
    expect(view.lock).toBe("adjustment_pending");
    expect(view.total).toBe(view.subtotal);
    expect(view.parts).toEqual([]);
    expect(view.adjustments).toMatchObject([
      { kind: "discount_amount", value: 50_000, status: "pending_approval" },
    ]);

    const notices = await db.notification.findMany({ where: { kind: "discount_needs_approval" } });
    expect(notices).toMatchObject([
      { recipientId: admin.id, title: "B1: 500.00 ETB discount waits for approval" },
    ]);
  });

  it("gives the day-close preview the open bills, the totals by method and expected cash", async () => {
    const preview = await read<DayClosePreview>(cashier, "/api/v1/day/close");
    // EPIC-03's nine open bills and tabs, and four of the five here; L3 is paid.
    expect(preview.openBills).toHaveLength(13);
    expect(preview.openBills.map((bill) => bill.label)).not.toContain("L3");
    expect(preview.totals).toEqual([
      { method: "cash", amount: 132_000, tips: 10_000, count: 1 },
      { method: "telebirr", amount: 91_000, tips: 5_000, count: 1 },
      { method: "cbe_birr", amount: expect.any(Number), tips: 0, count: 1 },
    ]);
    // The 2,000 birr float plus the cash and its tip (ARCH-009 §6).
    expect(preview.expectedCash).toBe(200_000 + 132_000 + 10_000);
  });

  it("sends Telebirr, CBE Birr and Card to the simulated provider", async () => {
    const settings = await read<PaymentSettingsView>(admin.cookie, "/api/v1/settings/payments");
    const byMethod = new Map(settings.methods.map((row) => [row.method, row.provider]));
    for (const method of DEMO_PROVIDER_METHODS) expect(byMethod.get(method)).toBe("simulated");
  });

  it("leaves EPIC-03's boards their data", async () => {
    const floor = JSON.stringify(await read(cashier, "/api/v1/floor"));
    for (const label of ["L1", "L2", "L4", "T2", "T3", "V2", "L5", "T1", "V1", "B1"]) {
      expect(floor).toContain(label);
    }
    const approvals = JSON.stringify(await read(cashier, "/api/v1/approvals"));
    expect(approvals).toContain("L4");
  });
});
