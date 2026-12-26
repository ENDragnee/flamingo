import { describe, expect, it } from "vitest";

import { assertChargeInput } from "./charge-input";
import {
  InvalidSignatureError,
  isPaymentProviderError,
  PaymentNotFoundError,
  PaymentRejectedError,
  ProviderBusyError,
  ProviderUnavailableError,
} from "./errors";
import { isPaymentProviderId, paymentProviderId, type ChargeInput } from "./types";

const id = paymentProviderId("test");

const input = (overrides: Partial<ChargeInput> = {}): ChargeInput => ({
  reference: "ref-1",
  amountMinor: 110_000,
  currency: "ETB",
  method: "telebirr",
  phone: "+251911234567",
  expiresAt: new Date("2026-12-26T18:01:30Z"),
  callbackUrl: null,
  metadata: {},
  ...overrides,
});

const reasonOf = (call: () => void): string | null => {
  try {
    call();
    return null;
  } catch (error) {
    return error instanceof PaymentRejectedError ? error.reason : "not a rejection";
  }
};

describe("paymentProviderId", () => {
  it("takes a lowercase slug", () => {
    expect(paymentProviderId("yagoutpay")).toBe("yagoutpay");
    expect(isPaymentProviderId("chapa")).toBe(true);
  });

  it.each(["", "C", "Chapa", "1chapa", "cha pa", "a".repeat(33)])("refuses %j", (value) => {
    expect(() => paymentProviderId(value)).toThrow(TypeError);
    expect(isPaymentProviderId(value)).toBe(false);
  });
});

describe("assertChargeInput", () => {
  it("accepts a valid charge", () => {
    expect(reasonOf(() => assertChargeInput(id, input()))).toBeNull();
  });

  it.each([0, -100, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 2])(
    "refuses the amount %s as invalid_amount",
    (amountMinor) => {
      expect(reasonOf(() => assertChargeInput(id, input({ amountMinor })))).toBe("invalid_amount");
    },
  );

  it("refuses another currency", () => {
    const usd = input({ currency: "USD" as "ETB" });
    expect(reasonOf(() => assertChargeInput(id, usd))).toBe("invalid_amount");
  });

  it.each(["0911234567", "251911234567", "+0911234567", "+2519", ""])(
    "refuses the phone %j",
    (phone) => {
      expect(reasonOf(() => assertChargeInput(id, input({ phone })))).toBe("invalid_input");
    },
  );

  it("refuses a blank reference or method", () => {
    expect(reasonOf(() => assertChargeInput(id, input({ reference: " " })))).toBe("invalid_input");
    expect(reasonOf(() => assertChargeInput(id, input({ method: "" })))).toBe("unsupported_method");
  });
});

describe("errors", () => {
  it("carry a code, the provider and whether a retry may help", () => {
    const unavailable = new ProviderUnavailableError(id, "down");
    expect(unavailable).toMatchObject({
      code: "provider_unavailable",
      retryable: true,
      provider: id,
    });
    expect(new ProviderBusyError(id, "slow down")).toBeInstanceOf(ProviderUnavailableError);
    expect(new InvalidSignatureError(id)).toMatchObject({
      code: "invalid_signature",
      retryable: false,
    });
    expect(new PaymentNotFoundError(id, "ref-1")).toMatchObject({
      code: "not_found",
      reference: "ref-1",
    });
    expect(new PaymentRejectedError(id, "declined")).toMatchObject({
      code: "rejected",
      reason: "declined",
    });
  });

  it("are told apart from other errors", () => {
    expect(isPaymentProviderError(new PaymentRejectedError(id, "invalid_code"))).toBe(true);
    expect(isPaymentProviderError(new Error("other"))).toBe(false);
    expect(new ProviderBusyError(id, "x").name).toBe("ProviderBusyError");
  });
});
