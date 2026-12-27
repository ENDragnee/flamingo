import {
  decideSettlement,
  InvalidSignatureError,
  PaymentNotFoundError,
  PaymentRejectedError,
  ProviderBusyError,
  ProviderUnavailableError,
  type PaymentResult,
} from "@waldo/payments";
import { contractChargeInput, describePaymentProviderContract } from "@waldo/payments/testing";
import { describe, expect, it } from "vitest";

import {
  FAKE_YAGOUTPAY_BASE_URL,
  FAKE_YAGOUTPAY_CLIENT_ID,
  FAKE_YAGOUTPAY_CLIENT_SECRET,
  FAKE_YAGOUTPAY_WEBHOOK_SECRET,
  FakeYagoutPay,
} from "../__tests__/fake-yagoutpay";
import { useMswServer } from "../__tests__/server";
import { createYagoutPayClient } from "../client/yagoutpay-client";
import { yagoutPaySignature } from "../webhooks/signature";
import { toYagoutPayPhone, YagoutPayPaymentProvider } from "./yagoutpay-provider";

const server = useMswServer();

const NOW = new Date("2026-12-26T18:00:00Z");
const STATUS_OF = { succeeded: "completed", failed: "failed", cancelled: "cancelled" } as const;

function build(chargeTimeoutSeconds = 90) {
  const clock = () => NOW;
  const yagoutpay = new FakeYagoutPay(clock);
  server.use(...yagoutpay.handlers);
  const provider = new YagoutPayPaymentProvider({
    client: createYagoutPayClient({
      clientId: FAKE_YAGOUTPAY_CLIENT_ID,
      clientSecret: FAKE_YAGOUTPAY_CLIENT_SECRET,
      baseUrl: FAKE_YAGOUTPAY_BASE_URL,
      timeoutMs: 5_000,
      clock,
    }),
    webhookSecret: FAKE_YAGOUTPAY_WEBHOOK_SECRET,
    chargeTimeoutSeconds,
    returnUrls: {
      successUrl: "https://app.example.test/pay/success",
      failUrl: "https://app.example.test/pay/fail",
      cancelUrl: "https://app.example.test/pay/cancel",
    },
    clock,
  });
  return { yagoutpay, provider };
}

describePaymentProviderContract("YagoutPay adapter", () => {
  const { yagoutpay, provider } = build();
  return {
    provider,
    method: "TELEBIRR",
    complete: (ref, outcome) => yagoutpay.setStatus(ref.reference, STATUS_OF[outcome]),
    signedWebhook: (ref) => yagoutpay.webhook(ref.reference),
    otp: null,
    simulateOutage: () => yagoutpay.outage(),
  };
});

const errorOf = async (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: unknown) => error,
  );

describe("YagoutPayPaymentProvider (YagoutPay specifics)", () => {
  const start = async (
    method = "TELEBIRR",
    overrides: Parameters<typeof contractChargeInput>[1] = {},
  ) => {
    const built = build();
    const input = contractChargeInput(method, overrides);
    const action = await built.provider.createCharge(input);
    const ref = { reference: input.reference, providerReference: action.providerReference };
    return { ...built, input, action, ref };
  };

  it("opens a session with our reference and the amount in ETB, then pays it directly", async () => {
    const { yagoutpay, input, action } = await start("TELEBIRR", {
      amountMinor: 110_050,
      phone: "+251922334455",
    });
    const [, create, pay] = yagoutpay.requests;
    expect(create?.body).toMatchObject({
      requestId: input.reference,
      amount: 1100.5,
      customerPhone: "251922334455",
      successUrl: "https://app.example.test/pay/success",
    });
    expect(pay).toMatchObject({
      path: "/checkout/sessions/cs_fake_1/pay",
      body: { paymentMethod: "TELEBIRR", customerPhone: "251922334455" },
    });
    expect(action).toEqual({
      kind: "ussd_push",
      providerReference: "cs_fake_1",
      expiresAt: new Date(NOW.getTime() + 90_000),
    });
  });

  it("answers CBE-MB with its payment code and MASTERCARD with its card form", async () => {
    expect((await start("CBE-MB")).action).toEqual({
      kind: "payment_code",
      providerReference: "cs_fake_1",
      code: "4400123456",
    });
    expect((await start("MASTERCARD")).action).toEqual({
      kind: "redirect",
      providerReference: "cs_fake_1",
      url: "https://yagoutpay.fake.test/card/form",
    });
    expect((await start("DASHEN-SUPERAPP")).action.kind).toBe("ussd_push");
  });

  it("starts a card with no phone: neither the session nor the pay carries one (FEATURE-0411)", async () => {
    const { yagoutpay, action } = await start("MASTERCARD", { phone: null });
    const [, create, pay] = yagoutpay.requests;
    expect(create?.body).not.toHaveProperty("customerPhone");
    expect(pay).toMatchObject({ body: { paymentMethod: "MASTERCARD" } });
    expect(pay?.body).not.toHaveProperty("customerPhone");
    expect(action).toEqual({
      kind: "redirect",
      providerReference: "cs_fake_1",
      url: "https://yagoutpay.fake.test/card/form",
    });
  });

  it("refuses a phone-less charge for a method that needs a phone as invalid input", async () => {
    const { provider } = build();
    const error = await errorOf(
      provider.createCharge(contractChargeInput("TELEBIRR", { phone: null })),
    );
    expect(error).toMatchObject({ reason: "invalid_input" });
  });

  it("ends the prompt with the session, at most the app's timeout", async () => {
    const { provider } = build(3_600);
    const action = await provider.createCharge(contractChargeInput("TELEBIRR"));
    expect(action).toMatchObject({ expiresAt: new Date(NOW.getTime() + 600_000) });
  });

  it("reads the amount back to the santim", async () => {
    const { yagoutpay, provider, ref } = await start("TELEBIRR", { amountMinor: 110_001 });
    yagoutpay.setStatus(ref.reference, "completed");
    expect(await provider.verify(ref)).toMatchObject({
      status: "succeeded",
      amountMinor: 110_001,
      feeMinor: null,
      method: "TELEBIRR",
      providerReference: "cs_fake_1",
      settledAt: new Date("2026-12-26T18:00:07+00:00"),
    });
  });

  it("reports a tampered amount as it is, so settlement refuses it", async () => {
    const { yagoutpay, provider, ref, input } = await start();
    yagoutpay.setAmount(ref.reference, 110_000);
    yagoutpay.setStatus(ref.reference, "completed");
    const decision = decideSettlement(
      {
        provider: "yagoutpay",
        reference: input.reference,
        amountMinor: input.amountMinor,
        currency: "ETB",
        state: "open",
      },
      await provider.verify(ref),
    );
    expect(decision).toEqual({ kind: "refuse", reason: "amount_mismatch" });
  });

  it("refuses an amount it cannot read as whole santim", async () => {
    const { yagoutpay, provider, ref } = await start();
    yagoutpay.setAmount(ref.reference, 1100.005);
    yagoutpay.setStatus(ref.reference, "completed");
    expect(await errorOf(provider.verify(ref))).toMatchObject({ reason: "invalid_amount" });
  });

  it.each([
    ["open", null, "pending", null],
    ["pending", null, "pending", null],
    ["processing", null, "pending", null],
    ["failed", "Insufficient balance", "failed", "insufficient_balance"],
    ["failed", null, "failed", "other"],
    ["expired", null, "failed", "timed_out"],
    ["cancelled", null, "cancelled", "declined"],
  ] as const)("maps session status %s (%s) to %s, %s", async (session, words, status, reason) => {
    const { yagoutpay, provider, ref } = await start();
    yagoutpay.setStatus(ref.reference, session, words);
    const result = (await provider.verify(ref)) as PaymentResult & { reason?: string };
    expect({ status: result.status, reason: result.reason ?? null }).toEqual({ status, reason });
  });

  it("refuses under 1 ETB, a requestId over 128 characters and a phone that is not Ethiopian, before calling YagoutPay", async () => {
    const { yagoutpay, provider } = build();
    for (const [overrides, reason] of [
      [{ amountMinor: 99 }, "invalid_amount"],
      [{ reference: "r".repeat(129) }, "invalid_input"],
      [{ phone: "+14155550100" }, "invalid_input"],
    ] as const) {
      const error = await errorOf(
        provider.createCharge(contractChargeInput("TELEBIRR", overrides)),
      );
      expect(error).toMatchObject({ code: "rejected", reason });
    }
    expect(yagoutpay.requests).toEqual([]);
  });

  it("refuses a method YagoutPay does not offer", async () => {
    const { provider } = build();
    expect(await errorOf(provider.createCharge(contractChargeInput("AWASH")))).toMatchObject({
      reason: "unsupported_method",
    });
  });

  it("treats a retry while the first pay is starting as started", async () => {
    const { provider } = build();
    const input = contractChargeInput("TELEBIRR");
    await provider.createCharge(input);
    expect(await provider.createCharge(input)).toMatchObject({
      kind: "ussd_push",
      providerReference: "cs_fake_1",
    });
  });

  it("refuses to pay a finished session again", async () => {
    const { yagoutpay, provider } = build();
    const input = contractChargeInput("TELEBIRR");
    await provider.createCharge(input);
    yagoutpay.setStatus(input.reference, "failed");
    expect(await errorOf(provider.createCharge(input))).toMatchObject({ reason: "declined" });
  });

  it.each([
    [403, "direct_api_not_allowed", ProviderUnavailableError],
    [403, "ip_not_allowed", ProviderUnavailableError],
    [500, "server_error", ProviderUnavailableError],
    [429, "rate_limited", ProviderBusyError],
    [400, "invalid_mobile", PaymentRejectedError],
    [400, "validation_error", PaymentRejectedError],
    [422, "something_new", PaymentRejectedError],
  ] as const)("translates HTTP %s %s into %o", async (status, code, type) => {
    const { yagoutpay, provider } = build();
    await provider.verify({ reference: "warm-up", providerReference: null }).catch(() => undefined);
    yagoutpay.nextAnswer = { status, body: { success: false, error: code, message: code } };
    expect(await errorOf(provider.createCharge(contractChargeInput("TELEBIRR")))).toBeInstanceOf(
      type,
    );
  });

  it("translates an unknown request id into PaymentNotFoundError", async () => {
    const { provider } = build();
    expect(
      await errorOf(provider.verify({ reference: "nope", providerReference: null })),
    ).toBeInstanceOf(PaymentNotFoundError);
  });

  describe("webhooks", () => {
    it("refuses a stale delivery and a wrong secret", async () => {
      const { yagoutpay, provider, ref } = await start();
      const stale = yagoutpay.webhook(ref.reference, { at: new Date(NOW.getTime() - 301_000) });
      expect(() => provider.parseWebhook(stale)).toThrow(InvalidSignatureError);
      const wrong = yagoutpay.webhook(ref.reference, { secret: "whsec_another" });
      expect(() => provider.parseWebhook(wrong)).toThrow(InvalidSignatureError);
    });

    it("names the charge, the session and the event id", async () => {
      const { yagoutpay, provider, ref } = await start();
      yagoutpay.setStatus(ref.reference, "completed");
      expect(provider.parseWebhook(yagoutpay.webhook(ref.reference))).toEqual({
        provider: "yagoutpay",
        reference: ref.reference,
        providerReference: "cs_fake_1",
        status: "succeeded",
        eventId: "evt_cs_fake_1_completed",
      });
    });

    it("ignores refund, dispute and B2C events", async () => {
      const { yagoutpay, provider, ref } = await start();
      for (const type of ["refund.succeeded", "dispute.opened", "b2c.completed"]) {
        expect(provider.parseWebhook(yagoutpay.webhook(ref.reference, { type }))).toBeNull();
      }
    });

    it("refuses a signed body that is not JSON or names no requestId", () => {
      const { provider } = build();
      const t = NOW.getTime() / 1_000;
      for (const rawBody of [
        "nope",
        JSON.stringify({ id: "evt_1", type: "payment.succeeded", data: {} }),
      ]) {
        const headers = {
          "x-yagoutpay-signature": `t=${t},v1=${yagoutPaySignature(FAKE_YAGOUTPAY_WEBHOOK_SECRET, t, rawBody)}`,
        };
        expect(() => provider.parseWebhook({ headers, rawBody })).toThrow(PaymentRejectedError);
      }
    });
  });

  it("supports neither closing a session, a one-time code nor a method list", () => {
    const { provider } = build();
    expect([
      provider.closeCheckout.supported,
      provider.otp.supported,
      provider.methods.supported,
    ]).toEqual([false, false, false]);
  });

  it("refuses options it cannot run with", () => {
    const client = createYagoutPayClient({
      clientId: "a",
      clientSecret: "b",
      baseUrl: FAKE_YAGOUTPAY_BASE_URL,
      timeoutMs: 1,
    });
    const returnUrls = {
      successUrl: "https://a.test",
      failUrl: "https://a.test",
      cancelUrl: "https://a.test",
    };
    expect(
      () =>
        new YagoutPayPaymentProvider({
          client,
          webhookSecret: "s",
          chargeTimeoutSeconds: 1,
          returnUrls,
        }),
    ).toThrow(RangeError);
    expect(
      () =>
        new YagoutPayPaymentProvider({
          client,
          webhookSecret: "",
          chargeTimeoutSeconds: 90,
          returnUrls,
        }),
    ).toThrow(RangeError);
  });
});

describe("toYagoutPayPhone", () => {
  it.each([
    ["+251911234567", "251911234567"],
    ["251711234567", "251711234567"],
    ["0911234567", "251911234567"],
    ["+251 911-234-567", "251911234567"],
    ["+14155550100", null],
    ["911234567", null],
  ])("%s → %s", (phone, expected) => {
    expect(toYagoutPayPhone(phone)).toBe(expected);
  });
});
