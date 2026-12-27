import type { ChargeView, PaymentReviewEntry, PaymentSettingsView } from "@waldo/contracts";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { clock } from "@/server/clock";
import { db } from "@/server/db";
import { buildPayments, payments, simulatedPayments } from "@/server/payments";
import { auditEntries, signedInStaff } from "./helpers";
import { pay, serveRound, viewOf, type Cookies } from "./billing-helpers";
import { chargeOf, pollCharge, signedWebhook, startCharge, sweep } from "./charges-helpers";
import { call, dataOf, errorOf, menuItem, openBill, openDay } from "./service-helpers";
import { addSection, addTable } from "./venue-helpers";

/**
 * Card through direct pay (FEATURE-0411, tasks 11.1 to 11.3; DEC-0043;
 * payment-gateway spec "Card payments", "Manual fallback"; EPIC-04/D8, D10,
 * D12) through the mounted `/api` route against a real database, with the
 * simulated provider, whose card answers with a form and goes by the last
 * digit of the amount in whole birr: a tip of 1 ETB is a refused card, 5 ETB
 * a gateway that cannot be reached. Each test moves the app's clock, which
 * the simulated provider reads too.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "card-boss@example.et");
const cashier = await signedInStaff("cashier", "card-cashier@example.et");
const waiter = await signedInStaff("waiter", "card-waiter@example.et");
const bartender = await signedInStaff("bartender", "card-bar@example.et");
const kitchen = await signedInStaff("kitchen", "card-kitchen@example.et");

let now = new Date("2026-12-27T09:00:00+03:00");
const later = (seconds: number) => {
  now = new Date(now.getTime() + seconds * 1_000);
};
beforeEach(() => {
  later(600);
  vi.spyOn(clock, "now").mockImplementation(() => now);
});
afterEach(async () => {
  vi.restoreAllMocks();
  simulatedPayments.setUnavailable(false);
  await db.paymentMethodProvider.deleteMany({});
});

vi.spyOn(clock, "now").mockImplementation(() => now);
await openDay(cashier.cookie, 0);
const kitfo = await menuItem(admin.cookie, "Kitfo", "kitchen", 110_000);
const lounge = await addSection("Card corner", admin.cookie);
vi.restoreAllMocks();

const cookies: Cookies = {
  owner: waiter.cookie,
  cashier: cashier.cookie,
  bar: bartender.cookie,
  kitchen: kitchen.cookie,
};

/** A table bill of the waiter's with one 1,100 ETB Kitfo served, and its whole part. */
async function servedPart(label: string) {
  const table = await addTable(lounge.id, label, admin.cookie);
  const bill = await openBill(table.id, waiter.cookie);
  await serveRound(bill.id, [[kitfo.serveId, 1]], cookies);
  const [part] = (await viewOf(bill.id, waiter.cookie)).parts;
  return { bill, part: part! };
}

async function cardCharge(partId: string, tip?: number): Promise<ChargeView> {
  const response = await startCharge(
    partId,
    { method: "card", ...(tip === undefined ? {} : { tip }) },
    waiter.cookie,
  );
  expect(response.status).toBe(201);
  return chargeOf(response);
}

async function polled(id: string): Promise<ChargeView> {
  const response = await pollCharge(id, waiter.cookie);
  expect(response.status).toBe(200);
  return chargeOf(response);
}

const paymentsOn = (partId: string) =>
  db.payment.findMany({ where: { billPartId: partId }, orderBy: { at: "asc" } });

/** Admin's settings, saved for Card with the version read. */
async function setCard(provider: "simulated" | "yagoutpay" | "chapa" | null) {
  const { version, discountLimit } = await dataOf<PaymentSettingsView>(
    await call("GET", "/api/v1/settings/payments", admin.cookie),
  );
  return call("PUT", "/api/v1/settings/payments", admin.cookie, {
    discountLimit,
    methods: [{ method: "card", provider }],
    version,
  });
}

const reviewList = async () =>
  dataOf<PaymentReviewEntry[]>(await call("GET", "/api/v1/payments/review", admin.cookie));

describe("Card takes a provider (11.1)", () => {
  it("YagoutPay's code for Card is MASTERCARD; Chapa takes no card; the simulated one does", () => {
    const all = buildPayments({
      BETTER_AUTH_URL: "https://flamingo.example.et",
      BETTER_AUTH_SECRET: "a-secret-that-is-at-least-32-characters-long",
      CHAPA_ENABLED: true,
      CHAPA_SECRET_KEY: "chapa-test-key",
      CHAPA_WEBHOOK_SECRET: "chapa-webhook-secret",
      YAGOUTPAY_ENABLED: true,
      YAGOUTPAY_CLIENT_ID: "yagoutpay-test-id",
      YAGOUTPAY_CLIENT_SECRET: "yagoutpay-test-secret",
      YAGOUTPAY_WEBHOOK_SECRET: "yagoutpay-test-webhook",
      YAGOUTPAY_SANDBOX: true,
      PAYMENTS_SIMULATED_ENABLED: true,
    }).payments;
    expect(all.walletCode("yagoutpay", "card")).toBe("MASTERCARD");
    expect(all.walletCode("chapa", "card")).toBeNull();
    expect(all.walletCode("simulated", "card")).toBe("card");
  });

  it("Card is listed in the settings, and saving Chapa for it is refused", async () => {
    // As if Chapa and YagoutPay were switched on in this deployment.
    const isEnabled = payments.registry.isEnabled.bind(payments.registry);
    vi.spyOn(payments.registry, "isEnabled").mockImplementation(
      (name) => name === "chapa" || name === "yagoutpay" || isEnabled(name),
    );
    const view = await dataOf<PaymentSettingsView>(
      await call("GET", "/api/v1/settings/payments", admin.cookie),
    );
    expect(view.methods).toContainEqual({ method: "card", provider: null, resolved: "simulated" });

    const chapa = await setCard("chapa");
    expect(chapa.status).toBe(422);
    expect((await errorOf(chapa)).details).toEqual({
      fields: [{ field: "methods.0.provider", messages: ["Chapa does not take Card"] }],
    });
    expect(await db.paymentMethodProvider.count()).toBe(0);

    const yagoutpay = await setCard("yagoutpay");
    expect(yagoutpay.status).toBe(200);
    expect((await dataOf<PaymentSettingsView>(yagoutpay)).methods).toContainEqual({
      method: "card",
      provider: "yagoutpay",
      resolved: "yagoutpay",
    });
  });
});

describe("Start a card charge (11.2)", () => {
  it("takes no phone, answers with the card form, and keeps it on the charge for a reload", async () => {
    const { bill, part } = await servedPart("K1");
    const charge = await cardCharge(part.id);
    expect(charge).toMatchObject({
      billPartId: part.id,
      method: "card",
      provider: "simulated",
      amount: 110_000,
      phoneMasked: null,
      status: "pending",
      failure: null,
      action: {
        kind: "redirect",
        url: expect.stringMatching(/^https:\/\/simulated\.invalid\/card\/SIM-/),
      },
      providerRef: null,
    });
    const row = await db.gatewayCharge.findUniqueOrThrow({ where: { id: charge.id } });
    expect(row).toMatchObject({
      phoneMasked: null,
      formUrl: (charge.action as { url: string }).url,
    });
    // A reload asks again and still shows the form.
    later(1);
    expect(await polled(charge.id)).toMatchObject({ status: "pending", action: charge.action });
    expect((await viewOf(bill.id, waiter.cookie)).parts[0]).toMatchObject({
      status: "due",
      pendingCharge: { id: charge.id, method: "card" },
    });
  });

  it("refuses a phone with a card, and mobile money without one", async () => {
    const { part } = await servedPart("K2");
    const card = await startCharge(part.id, { method: "card", phone: "0911234566" }, waiter.cookie);
    expect(card.status).toBe(422);
    expect((await errorOf(card)).details).toEqual({
      fields: [{ field: "phone", messages: ["A card takes no phone number"] }],
    });
    const telebirr = await startCharge(part.id, { method: "telebirr" }, waiter.cookie);
    expect(telebirr.status).toBe(422);
    expect(await db.gatewayCharge.count({ where: { billPartId: part.id } })).toBe(0);
  });

  it('settles only after verify, by polling, with the reference returned automatically (spec "Card payments")', async () => {
    const { bill, part } = await servedPart("K3");
    const charge = await cardCharge(part.id, 10_000);
    // The form says paid, the provider not yet: still waiting.
    later(3);
    expect(await polled(charge.id)).toMatchObject({ status: "pending" });
    expect(await paymentsOn(part.id)).toEqual([]);

    // The next check, 3 s after the last (D8), finds the provider's success.
    later(3);
    const done = await polled(charge.id);
    expect(done).toMatchObject({ status: "succeeded", action: null });
    expect(done.providerRef).toMatch(/^SIM-/);
    const [payment] = await paymentsOn(part.id);
    expect(payment).toMatchObject({
      method: "card",
      entry: "gateway",
      amount: 110_000,
      tip: 10_000,
      reference: done.providerRef,
      chargeId: charge.id,
      manualReason: null,
    });
    const view = await viewOf(bill.id, waiter.cookie);
    expect(view.bill.status).toBe("paid");
    expect(view.parts[0]!.payments[0]).toMatchObject({
      method: "card",
      entry: "gateway",
      reference: done.providerRef,
    });
  });

  it("settles through the webhook once verified", async () => {
    const { bill, part } = await servedPart("K4");
    const charge = await cardCharge(part.id);
    later(5);
    const response = await signedWebhook(charge.id);
    expect(response.status).toBe(200);
    expect(await dataOf(response)).toEqual({ status: "stored", settlement: "settled" });
    expect((await viewOf(bill.id, waiter.cookie)).bill.status).toBe("paid");
    expect(await paymentsOn(part.id)).toMatchObject([{ method: "card", entry: "gateway" }]);
  });

  it("settles through charges-sweep when nobody polls", async () => {
    const { part } = await servedPart("K5");
    const charge = await cardCharge(part.id);
    later(25);
    expect(await sweep()).toMatchObject({ ran: true });
    expect(await db.gatewayCharge.findUnique({ where: { id: charge.id } })).toMatchObject({
      status: "succeeded",
    });
    expect(await paymentsOn(part.id)).toMatchObject([{ method: "card", entry: "gateway" }]);
  });

  it("a refused card fails with the reason and records nothing", async () => {
    const { bill, part } = await servedPart("K6");
    // 1,101 ETB with the tip: the simulated card is refused.
    const charge = await cardCharge(part.id, 100);
    later(5);
    expect(await polled(charge.id)).toMatchObject({
      status: "failed",
      failure: "wrong_pin",
      action: null,
    });
    expect(await paymentsOn(part.id)).toEqual([]);
    expect((await viewOf(bill.id, waiter.cookie)).parts[0]).toMatchObject({
      status: "due",
      pendingCharge: null,
    });
  });
});

describe("The typed POS reference stays as the fallback (11.3)", () => {
  it("with no provider for Card, card is typed with its POS reference as before", async () => {
    const { part } = await servedPart("F1");
    // Card set to YagoutPay, which is switched off here: Card has no provider.
    await db.paymentMethodProvider.create({ data: { method: "card", provider: "yagoutpay" } });
    const charge = await startCharge(part.id, { method: "card" }, waiter.cookie);
    expect(charge.status).toBe(503);
    expect(await errorOf(charge)).toMatchObject({
      message:
        "Card payment through the provider is not available now. Enter the POS approval reference",
      details: { reason: "provider_unavailable" },
    });

    const typed = await pay(
      part.id,
      { entry: "pos", method: "card", reference: "APP-1" },
      waiter.cookie,
    );
    expect(typed.status).toBe(201);
    expect(await paymentsOn(part.id)).toMatchObject([
      { method: "card", entry: "pos", reference: "APP-1", manualReason: null },
    ]);
    expect((await reviewList()).map((entry) => entry.payment.reference)).not.toContain("APP-1");
  });

  it("with the provider unreachable, the typed card needs a reason and is listed for review (D10)", async () => {
    expect((await setCard("simulated")).status).toBe(200);
    const { part } = await servedPart("F2");
    simulatedPayments.setUnavailable(true);
    expect(await cardCharge(part.id)).toMatchObject({
      status: "failed",
      failure: "provider_unavailable",
    });
    simulatedPayments.setUnavailable(false);

    const bare = await pay(
      part.id,
      { entry: "pos", method: "card", reference: "APP-2" },
      waiter.cookie,
    );
    expect(bare.status).toBe(422);
    expect((await errorOf(bare)).details).toEqual({
      fields: [
        {
          field: "reason",
          messages: ["Card is charged through the provider. Say why it is typed in instead"],
        },
      ],
    });
    expect(await paymentsOn(part.id)).toEqual([]);

    const typed = await pay(
      part.id,
      { entry: "pos", method: "card", reference: "APP-2", reason: "Card form would not load" },
      waiter.cookie,
    );
    expect(typed.status).toBe(201);
    const [payment] = await paymentsOn(part.id);
    expect(payment).toMatchObject({
      method: "card",
      entry: "pos",
      reference: "APP-2",
      manualReason: "Card form would not load",
      reviewedAt: null,
    });
    const listed = (await reviewList()).find((entry) => entry.payment.id === payment!.id);
    expect(listed).toMatchObject({
      flag: "manual",
      payment: { entry: "pos", reference: "APP-2", manualReason: "Card form would not load" },
    });
    const [entry] = await auditEntries("payment.manual", waiter.id);
    expect(entry).toMatchObject({
      entityId: payment!.id,
      after: {
        method: "card",
        entry: "pos",
        reference: "APP-2",
        reason: "Card form would not load",
      },
    });

    const reviewed = await call("POST", `/api/v1/payments/${payment!.id}/review`, admin.cookie);
    expect(reviewed.status).toBe(200);
    expect((await reviewList()).map((row) => row.payment.id)).not.toContain(payment!.id);
  });
});
