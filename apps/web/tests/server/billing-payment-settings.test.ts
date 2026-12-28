import type { PaymentSettingsView } from "@waldo/contracts";
import { afterAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { buildPayments } from "@/server/payments";
import { auditEntries, signedInStaff } from "./helpers";
import { call, dataOf, errorOf } from "./service-helpers";

/**
 * The providers and the payment settings (FEATURE-0410, tasks 10.1 and
 * 10.2; EPIC-04/D12, DEC-0041) through the mounted `/api` route, against a
 * real database. The test settings switch on the simulated provider only.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "ps-boss@example.et");
const cashier = await signedInStaff("cashier", "ps-cashier@example.et");

const read = (cookie: string) => call("GET", "/api/v1/settings/payments", cookie);
const save = (body: unknown, cookie = admin.cookie) =>
  call("PUT", "/api/v1/settings/payments", cookie, body);

const off = {
  BETTER_AUTH_URL: "https://flamingo.example.et",
  BETTER_AUTH_SECRET: "a-secret-that-is-at-least-32-characters-long",
  CHAPA_ENABLED: false,
  YAGOUTPAY_ENABLED: false,
  PAYMENTS_SIMULATED_ENABLED: false,
} as const;

describe("buildPayments", () => {
  it("builds each provider that is switched on, and the simulated one always", () => {
    const none = buildPayments(off).payments;
    expect(none.registry.listEnabled()).toEqual([]);
    expect(none.registry.get("simulated")).not.toBeNull();

    const all = buildPayments({
      ...off,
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
    expect(all.registry.listEnabled().map((provider) => provider.id)).toEqual([
      "simulated",
      "chapa",
      "yagoutpay",
    ]);
    expect(all.walletCode("chapa", "cbe_birr")).toBe("cbebirr");
    expect(all.walletCode("yagoutpay", "telebirr")).toBe("TELEBIRR");
    // YagoutPay's CBE-MB is CBE Birr (EPIC-04/D11 amendment).
    expect(all.walletCode("yagoutpay", "cbe_birr")).toBe("CBE-MB");
    expect(all.callbackUrl("chapa")).toBe(
      "https://flamingo.example.et/api/webhooks/payments/chapa",
    );
  });
});

describe("Payment settings", () => {
  it("admin reads the limit, the provider of each method and what is switched on", async () => {
    const response = await read(admin.cookie);
    expect(response.status).toBe(200);
    expect(await dataOf<PaymentSettingsView>(response)).toEqual({
      discountLimit: 20_000,
      methods: [
        { method: "card", provider: null, resolved: "simulated" },
        { method: "telebirr", provider: null, resolved: "simulated" },
        { method: "cbe_birr", provider: null, resolved: "simulated" },
      ],
      available: ["simulated"],
      version: expect.any(Number),
    });
  });

  it("only admin manages them", async () => {
    expect((await read(cashier.cookie)).status).toBe(403);
    expect((await save({ discountLimit: 1, methods: [], version: 0 }, cashier.cookie)).status).toBe(
      403,
    );
  });

  it("a provider that is switched off cannot be saved", async () => {
    const { version } = await dataOf<PaymentSettingsView>(await read(admin.cookie));
    const response = await save({
      discountLimit: 20_000,
      methods: [{ method: "telebirr", provider: "chapa" }],
      version,
    });
    expect(response.status).toBe(422);
    expect((await errorOf(response)).details).toEqual({
      fields: [
        { field: "methods.0.provider", messages: ["Chapa is switched off in this deployment"] },
      ],
    });
    expect(await db.paymentMethodProvider.count()).toBe(0);
  });

  it("saves the limit and a provider, audited, and refuses a stale version", async () => {
    const { version } = await dataOf<PaymentSettingsView>(await read(admin.cookie));
    const response = await save({
      discountLimit: 30_000,
      methods: [{ method: "telebirr", provider: "simulated" }],
      version,
    });
    expect(response.status).toBe(200);
    const saved = await dataOf<PaymentSettingsView>(response);
    expect(saved).toMatchObject({
      discountLimit: 30_000,
      methods: [
        { method: "card", provider: null, resolved: "simulated" },
        { method: "telebirr", provider: "simulated", resolved: "simulated" },
        { method: "cbe_birr", provider: null, resolved: "simulated" },
      ],
      version: version + 1,
    });
    expect(await db.venueSettings.findUnique({ where: { id: 1 } })).toMatchObject({
      discountLimit: 30_000,
    });
    expect(
      await db.paymentMethodProvider.findUnique({ where: { method: "telebirr" } }),
    ).toMatchObject({ provider: "simulated", updatedById: admin.id });
    const [entry] = await auditEntries("settings.payments-changed", admin.id);
    expect(entry).toMatchObject({
      entityType: "settings",
      before: { discountLimit: 20_000, methods: { card: null, telebirr: null, cbe_birr: null } },
      after: {
        discountLimit: 30_000,
        methods: { card: null, telebirr: "simulated", cbe_birr: null },
      },
    });

    const stale = await save({ discountLimit: 1, methods: [], version });
    expect(stale.status).toBe(409);

    const cleared = await save({
      discountLimit: 30_000,
      methods: [{ method: "telebirr", provider: null }],
      version: saved.version,
    });
    expect(cleared.status).toBe(200);
    expect(await db.paymentMethodProvider.count()).toBe(0);
  });

  it("a method set to a provider switched off since resolves to none", async () => {
    await db.paymentMethodProvider.create({ data: { method: "cbe_birr", provider: "yagoutpay" } });
    const view = await dataOf<PaymentSettingsView>(await read(admin.cookie));
    expect(view.methods).toContainEqual({
      method: "cbe_birr",
      provider: "yagoutpay",
      resolved: null,
    });
    await db.paymentMethodProvider.delete({ where: { method: "cbe_birr" } });
  });
});
