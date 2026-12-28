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
  FAKE_CHAPA_BASE_URL,
  FAKE_CHAPA_OTP,
  FAKE_CHAPA_OTP_METHOD,
  FAKE_CHAPA_SECRET_KEY,
  FAKE_CHAPA_WEBHOOK_SECRET,
  FakeChapa,
  signChapa,
} from "../__tests__/fake-chapa";
import { useMswServer } from "../__tests__/server";
import { createChapaClient } from "../client/chapa-client";
import { ChapaPaymentProvider, toChapaPhoneNumber } from "./chapa-provider";

const server = useMswServer();

const NOW = new Date("2026-12-26T18:00:00Z");
const STATUS_OF = { succeeded: "success", failed: "failed", cancelled: "cancelled" } as const;

function build(chargeTimeoutSeconds = 90) {
  const chapa = new FakeChapa();
  server.use(...chapa.handlers);
  const provider = new ChapaPaymentProvider({
    client: createChapaClient({
      secretKey: FAKE_CHAPA_SECRET_KEY,
      baseUrl: FAKE_CHAPA_BASE_URL,
      timeoutMs: 5_000,
    }),
    webhookSecret: FAKE_CHAPA_WEBHOOK_SECRET,
    chargeTimeoutSeconds,
    clock: () => NOW,
  });
  return { chapa, provider };
}

describePaymentProviderContract("Chapa adapter", () => {
  const { chapa, provider } = build();
  return {
    provider,
    method: "telebirr",
    complete: (ref, outcome) => chapa.setStatus(ref.reference, STATUS_OF[outcome]),
    signedWebhook: (ref) => chapa.webhook(ref.reference),
    otp: { method: FAKE_CHAPA_OTP_METHOD, validCode: () => FAKE_CHAPA_OTP },
    simulateOutage: () => chapa.outage(),
  };
});

const errorOf = async (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: unknown) => error,
  );

describe("ChapaPaymentProvider (Chapa specifics)", () => {
  const start = async (overrides: Parameters<typeof contractChargeInput>[1] = {}) => {
    const built = build();
    const input = contractChargeInput("telebirr", overrides);
    const action = await built.provider.createCharge(input);
    const ref = { reference: input.reference, providerReference: action.providerReference };
    return { ...built, input, action, ref };
  };

  it("sends the exact santim amount, the phone without + and one idempotency key per reference", async () => {
    const { chapa, input } = await start({ phone: "+251922334455" });
    const request = chapa.requests[0];
    expect(request?.body).toMatchObject({
      amount: input.amountMinor,
      merchant_reference: input.reference,
      customer: { phone_number: "251922334455" },
      callback_url: input.callbackUrl,
    });
    expect(request?.headers.get("idempotency-key")).toBe(`direct-${input.reference}`);
  });

  it("refuses a reference over 20 characters or a phone that is not Ethiopian or missing, before calling Chapa", async () => {
    const { chapa, provider } = build();
    const cases = [{ reference: "r".repeat(21) }, { phone: "+14155550100" }, { phone: null }];
    for (const overrides of cases) {
      const error = await errorOf(
        provider.createCharge(contractChargeInput("telebirr", overrides)),
      );
      expect(error).toMatchObject({ code: "rejected", reason: "invalid_input" });
    }
    expect(chapa.requests).toEqual([]);
  });

  it("reports the amount and the service fee separately, both in santim", async () => {
    const { chapa, provider, ref } = await start();
    chapa.setStatus(ref.reference, "success");
    expect(await provider.verify(ref)).toMatchObject({
      status: "succeeded",
      amountMinor: 110_000,
      feeMinor: 300,
      method: "telebirr",
      providerReference: "CHFAKE1",
      settledAt: new Date("2026-12-01T10:05:00Z"),
    });
  });

  it("reports a tampered amount as it is, so settlement refuses it", async () => {
    const { chapa, provider, ref, input } = await start();
    chapa.setAmount(ref.reference, input.amountMinor * 100);
    chapa.setStatus(ref.reference, "success");
    const verified = await provider.verify(ref);
    const decision = decideSettlement(
      {
        provider: "chapa",
        reference: input.reference,
        amountMinor: input.amountMinor,
        currency: "ETB",
        state: "open",
      },
      verified,
    );
    expect(decision).toEqual({ kind: "refuse", reason: "amount_mismatch" });
  });

  it.each([
    ["failed", "Insufficient balance in wallet", "failed", "insufficient_balance"],
    ["failed", "Wrong PIN entered too many times", "failed", "wrong_pin"],
    ["failed", "Transaction timed out", "failed", "timed_out"],
    ["expired", null, "failed", "timed_out"],
    ["cancelled", null, "cancelled", "declined"],
    ["failed", "Customer rejected the request", "failed", "declined"],
    ["failed", null, "failed", "other"],
    ["blocked", null, "failed", "other"],
  ] as const)(
    "maps Chapa %s (%s) to %s with reason %s",
    async (chapaStatus, words, status, reason) => {
      const { chapa, provider, ref } = await start();
      chapa.setStatus(ref.reference, chapaStatus, words);
      const result = (await provider.verify(ref)) as Extract<
        PaymentResult,
        { status: "failed" | "cancelled" }
      >;
      expect({ status: result.status, reason: result.reason }).toEqual({ status, reason });
    },
  );

  it("treats a payment refunded since at Chapa's dashboard as taken", async () => {
    const { chapa, provider, ref } = await start();
    chapa.setStatus(ref.reference, "fully_refunded");
    expect((await provider.verify(ref)).status).toBe("succeeded");
  });

  it("finds a charge by our reference when Chapa does not know its own", async () => {
    const { provider, ref } = await start();
    const result = await provider.verify({ ...ref, providerReference: "CHUNKNOWN" });
    expect(result.reference).toBe(ref.reference);
  });

  it("ends the prompt as Chapa says, capped by the charge timeout", async () => {
    const { action } = await start();
    // Chapa's 5 minutes, capped to the 90 s the app waits.
    expect(action).toMatchObject({
      kind: "ussd_push",
      expiresAt: new Date(NOW.getTime() + 90_000),
    });
    const long = build(600);
    const longAction = await long.provider.createCharge(contractChargeInput("telebirr"));
    expect(longAction).toMatchObject({ expiresAt: new Date(NOW.getTime() + 300_000) });
    long.chapa.promptTimes = {
      created_at: "2026-12-01T10:00:00Z",
      expires_at: "2026-12-01T10:00:05Z",
    };
    const shortAction = await long.provider.createCharge(contractChargeInput("telebirr"));
    expect(shortAction).toMatchObject({ expiresAt: new Date(NOW.getTime() + 300_000) });
  });

  it("answers an OTP wallet with a six-digit code request, and refuses a malformed code locally", async () => {
    const { chapa, provider } = build();
    const input = contractChargeInput(FAKE_CHAPA_OTP_METHOD);
    const action = await provider.createCharge(input);
    expect(action).toEqual({ kind: "otp", providerReference: "CHFAKE1", otpLength: 6 });
    if (!provider.otp.supported) throw new Error("Expected otp");
    const ref = {
      reference: input.reference,
      providerReference: "CHFAKE1",
      method: FAKE_CHAPA_OTP_METHOD,
    };
    const before = chapa.requests.length;
    expect(await errorOf(provider.otp.port.authorize(ref, "12ab"))).toMatchObject({
      reason: "invalid_code",
    });
    expect(chapa.requests.length).toBe(before);
  });

  it.each([
    [500, { status: "error", message: "boom" }, ProviderUnavailableError],
    [503, {}, ProviderUnavailableError],
    [
      401,
      { status: "error", message: "Invalid API key", error: { code: "UNAUTHORIZED" } },
      ProviderUnavailableError,
    ],
    [429, { status: "error", message: "Slow down" }, ProviderBusyError],
    [404, "<html>gateway</html>", ProviderUnavailableError],
    [
      400,
      { status: "error", message: "Amount too high", error: { code: "INVALID_VALUE" } },
      PaymentRejectedError,
    ],
    [
      409,
      {
        status: "error",
        message: "Merchant reference has been used before",
        error: { code: "INVALID_STATE" },
      },
      PaymentRejectedError,
    ],
  ] as const)("translates HTTP %s on a charge into %o", async (status, body, type) => {
    const { chapa, provider } = build();
    chapa.nextAnswer = { status, body };
    const error = await errorOf(provider.createCharge(contractChargeInput("telebirr")));
    expect(error).toBeInstanceOf(type);
  });

  it("translates Chapa's not-found into PaymentNotFoundError", async () => {
    const { provider } = build();
    expect(
      await errorOf(provider.verify({ reference: "nope", providerReference: null })),
    ).toBeInstanceOf(PaymentNotFoundError);
  });

  it("lists only the methods Chapa can charge directly in ETB", async () => {
    const { provider } = build();
    if (!provider.methods.supported) throw new Error("Expected methods");
    expect(await provider.methods.port.list()).toEqual([
      { code: "telebirr", displayName: "Telebirr", type: "mobile_money" },
      { code: FAKE_CHAPA_OTP_METHOD, displayName: "CBE Birr", type: "other" },
    ]);
  });

  describe("webhooks", () => {
    it("refuses a body signed with another secret", async () => {
      const { chapa, provider, ref } = await start();
      expect(() => provider.parseWebhook(chapa.webhook(ref.reference, "another-secret"))).toThrow(
        InvalidSignatureError,
      );
    });

    it("ignores a refund or payout notice", () => {
      const { provider } = build();
      for (const webhook_type of ["refund", "payout"]) {
        const webhook = signChapa(
          JSON.stringify({ webhook_type, chapa_reference: "CH1", status: "success" }),
        );
        expect(provider.parseWebhook(webhook)).toBeNull();
      }
    });

    it("reads the older { event, data } envelope", () => {
      const { provider } = build();
      const webhook = signChapa(
        JSON.stringify({
          event: "charge.success",
          data: { tx_ref: "FLM-9", chapa_reference: "CH9", status: "success" },
        }),
      );
      expect(provider.parseWebhook(webhook)).toMatchObject({
        reference: "FLM-9",
        providerReference: "CH9",
        status: "succeeded",
      });
    });

    it("refuses a signed body that is not JSON or names no payment", () => {
      const { provider } = build();
      for (const raw of ["not json", JSON.stringify({ status: "success" })]) {
        expect(() => provider.parseWebhook(signChapa(raw))).toThrow(PaymentRejectedError);
      }
    });
  });

  it("refuses options it cannot run with", () => {
    const client = createChapaClient({
      secretKey: "k",
      baseUrl: FAKE_CHAPA_BASE_URL,
      timeoutMs: 1,
    });
    expect(
      () => new ChapaPaymentProvider({ client, webhookSecret: "s", chargeTimeoutSeconds: 10 }),
    ).toThrow(RangeError);
    expect(
      () => new ChapaPaymentProvider({ client, webhookSecret: "", chargeTimeoutSeconds: 90 }),
    ).toThrow(RangeError);
  });
});

describe("toChapaPhoneNumber", () => {
  it.each([
    ["+251911234567", "251911234567"],
    ["251711234567", "251711234567"],
    ["0911234567", "251911234567"],
    ["911234567", "251911234567"],
    ["+251 911 234 567", "251911234567"],
    ["+14155550100", null],
    ["0811234567", null],
    ["09112345", null],
  ])("%s → %s", (phone, expected) => {
    expect(toChapaPhoneNumber(phone)).toBe(expected);
  });
});
