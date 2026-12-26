import { describe, expect, it } from "vitest";

import { createFakePaymentProvider } from "../testing/fake-provider";
import { createPaymentRegistry, PaymentProviderNotEnabledError } from "./registry";

const chapa = createFakePaymentProvider({ id: "chapa", otpMethod: "cbebirr" }).provider;
const yagoutpay = createFakePaymentProvider({
  id: "yagoutpay",
  actionKind: "payment_code",
}).provider;

describe("createPaymentRegistry", () => {
  const registry = createPaymentRegistry([
    { provider: chapa, enabled: true },
    { provider: yagoutpay, enabled: false },
  ]);

  it("finds any registered provider by id, enabled or not", () => {
    expect(registry.get("chapa")).toBe(chapa);
    expect(registry.get("yagoutpay")).toBe(yagoutpay);
    expect(registry.get("stripe")).toBeNull();
  });

  it("gives only an enabled provider for a new charge", () => {
    expect(registry.requireEnabled("chapa")).toBe(chapa);
    expect(() => registry.requireEnabled("yagoutpay")).toThrow(PaymentProviderNotEnabledError);
    expect(() => registry.requireEnabled("stripe")).toThrow(/not registered/);
    expect(registry.isEnabled("yagoutpay")).toBe(false);
  });

  it("describes the enabled providers and their capabilities", () => {
    expect(registry.listEnabled()).toEqual([
      {
        id: "chapa",
        displayName: "Fake provider",
        actionKinds: ["ussd_push", "otp"],
        capabilities: {
          otp: { supported: true, reason: null },
          closeCheckout: { supported: false, reason: expect.any(String) },
          methods: { supported: false, reason: expect.any(String) },
        },
      },
    ]);
  });

  it("refuses the same id twice", () => {
    expect(() =>
      createPaymentRegistry([
        { provider: chapa, enabled: true },
        { provider: chapa, enabled: false },
      ]),
    ).toThrow(/twice/);
  });
});
