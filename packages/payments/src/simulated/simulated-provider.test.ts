import { describe, expect, it } from "vitest";

import { PaymentRejectedError, ProviderUnavailableError } from "../port/errors";
import type { PaymentResult } from "../port/types";
import { contractChargeInput, describePaymentProviderContract } from "../testing/contract";
import {
  createSimulatedProvider,
  simulatedOutcomeFor,
  simulatedOutcomeOf,
  type SimulatedMethod,
  type SimulatedProviderOptions,
} from "./simulated-provider";

const START = new Date("2026-12-26T18:00:00.000Z");

const TELEBIRR: SimulatedMethod = {
  code: "telebirr",
  displayName: "Telebirr",
  type: "mobile_money",
  action: "ussd_push",
};
const CARD: SimulatedMethod = {
  code: "card",
  displayName: "Card",
  type: "card",
  action: "redirect",
};

/** A clock that only moves when the test moves it. */
function testClock() {
  let now = START.getTime();
  return {
    now: () => new Date(now),
    advance(seconds: number) {
      now += seconds * 1_000;
    },
  };
}

function build(overrides: Partial<SimulatedProviderOptions> = {}) {
  const clock = testClock();
  const simulated = createSimulatedProvider({
    clock: clock.now,
    promptSeconds: 90,
    answerAfterSeconds: 4,
    methods: [TELEBIRR],
    webhookSecret: "simulated-test-secret",
    ...overrides,
  });
  return { ...simulated, clock };
}

const harness = (methods: readonly SimulatedMethod[]) => () => {
  const { provider, control } = build({ methods });
  const otp = methods.find((method) => method.action === "otp");
  return {
    provider,
    method: "telebirr",
    complete: control.complete,
    signedWebhook: control.signedWebhook,
    otp: otp ? { method: otp.code, validCode: control.otpCode } : null,
    simulateOutage: () => control.setUnavailable(true),
  };
};

describePaymentProviderContract("simulated (USSD prompt)", harness([TELEBIRR]));
describePaymentProviderContract(
  "simulated (USSD prompt, one-time code, payment code)",
  harness([
    TELEBIRR,
    { code: "otp-wallet", displayName: "Code wallet", type: "mobile_money", action: "otp" },
    { code: "bank-app", displayName: "Bank app", type: "bank", action: "payment_code" },
  ]),
);
describePaymentProviderContract("simulated (card form)", harness([TELEBIRR, CARD]));

describe("simulated provider references", () => {
  it("are built from the charge's reference, so a restarted provider never repeats one", async () => {
    const first = build();
    const a = await first.provider.createCharge(
      contractChargeInput("telebirr", { reference: "FL-RESTART-A" }),
    );
    // A new provider is what a restarted process builds: its counter starts again.
    const restarted = build();
    const b = await restarted.provider.createCharge(
      contractChargeInput("telebirr", { reference: "FL-RESTART-B" }),
    );
    expect(a.providerReference).toBe("SIM-FL-RESTART-A");
    expect(b.providerReference).toBe("SIM-FL-RESTART-B");
  });
});

describe("simulated provider flows", () => {
  const start = async (phone: string) => {
    const built = build();
    const input = contractChargeInput("telebirr", { phone });
    const action = await built.provider.createCharge(input);
    const ref = { reference: input.reference, providerReference: action.providerReference };
    return { ...built, input, action, ref, verify: () => built.provider.verify(ref) };
  };

  const failureOf = (result: PaymentResult) =>
    result.status === "failed" || result.status === "cancelled"
      ? { status: result.status, reason: result.reason }
      : { status: result.status };

  it("sends a 90 s prompt, then succeeds once the payer answers", async () => {
    const { action, clock, verify, input } = await start("+251911000000");
    expect(action).toMatchObject({
      kind: "ussd_push",
      expiresAt: new Date(START.getTime() + 90_000),
    });
    clock.advance(3);
    expect((await verify()).status).toBe("pending");
    clock.advance(1);
    expect(await verify()).toMatchObject({
      status: "succeeded",
      amountMinor: input.amountMinor,
      settledAt: new Date(START.getTime() + 4_000),
    });
  });

  it.each([
    ["+251911000001", { status: "failed", reason: "wrong_pin" }],
    ["+251911000002", { status: "failed", reason: "insufficient_balance" }],
    ["+251911000003", { status: "cancelled", reason: "declined" }],
  ] as const)("ends %s as %j after the payer answers", async (phone, expected) => {
    const { clock, verify } = await start(phone);
    expect((await verify()).status).toBe("pending");
    clock.advance(4);
    expect(failureOf(await verify())).toEqual(expected);
  });

  it("times out after 90 s with no answer", async () => {
    const { clock, verify } = await start("+251911000004");
    clock.advance(89);
    expect((await verify()).status).toBe("pending");
    clock.advance(1);
    expect(failureOf(await verify())).toEqual({ status: "failed", reason: "timed_out" });
  });

  it("cannot reach the wallet when the gateway is down, and keeps no charge", async () => {
    const { provider } = build();
    const input = contractChargeInput("telebirr", { phone: "+251911000005" });
    await expect(provider.createCharge(input)).rejects.toBeInstanceOf(ProviderUnavailableError);
    await expect(
      provider.verify({ reference: input.reference, providerReference: null }),
    ).rejects.toThrow(/not found/);
  });

  it("a charge closed while pending stays cancelled, even after the payer's answer was due", async () => {
    const { provider, clock, ref, verify } = await start("+251911000000");
    if (!provider.closeCheckout.supported) throw new Error("Expected closeCheckout");
    expect(await provider.closeCheckout.port.close(ref)).toEqual({ outcome: "closed" });
    clock.advance(10);
    expect((await verify()).status).toBe("cancelled");
  });

  it("is too late to close once paid", async () => {
    const { provider, clock, ref } = await start("+251911000000");
    if (!provider.closeCheckout.supported) throw new Error("Expected closeCheckout");
    clock.advance(4);
    expect(await provider.closeCheckout.port.close(ref)).toMatchObject({ outcome: "too_late" });
  });

  it("refuses a method it does not have and a reference used before", async () => {
    const { provider } = build();
    const unknown = provider.createCharge(contractChargeInput("cbe_birr"));
    await expect(unknown).rejects.toMatchObject({ reason: "unsupported_method" });
    const input = contractChargeInput("telebirr");
    await provider.createCharge(input);
    await expect(provider.createCharge(input)).rejects.toBeInstanceOf(PaymentRejectedError);
  });

  it("chooses the outcome by the phone's last digit unless told otherwise", async () => {
    expect(simulatedOutcomeOf("+251911000001")).toBe("wrong_pin");
    expect(simulatedOutcomeOf("+251911000009")).toBe("succeeds");
    const { provider, clock } = build({ outcomeFor: () => "low_balance" });
    const input = contractChargeInput("telebirr");
    await provider.createCharge(input);
    clock.advance(4);
    const result = await provider.verify({ reference: input.reference, providerReference: null });
    expect(failureOf(result)).toEqual({ status: "failed", reason: "insufficient_balance" });
  });

  it("answers a card with its form, takes no phone, and settles by the clock (FEATURE-0411)", async () => {
    const { provider, clock } = build({ methods: [TELEBIRR, CARD] });
    const input = contractChargeInput("card", { phone: null });
    const action = await provider.createCharge(input);
    expect(action).toEqual({
      kind: "redirect",
      providerReference: action.providerReference,
      url: `https://simulated.invalid/card/${action.providerReference}`,
    });
    const ref = { reference: input.reference, providerReference: action.providerReference };
    expect((await provider.verify(ref)).status).toBe("pending");
    clock.advance(4);
    expect((await provider.verify(ref)).status).toBe("succeeded");
  });

  it("chooses a card's outcome by the last digit of its amount in whole units", async () => {
    // 1,101 ETB: wrong PIN; 1,103 ETB: cancelled; 1,105 ETB: the gateway is down.
    expect(simulatedOutcomeFor({ phone: null, amountMinor: 110_100 })).toBe("wrong_pin");
    expect(simulatedOutcomeFor({ phone: null, amountMinor: 110_050 })).toBe("succeeds");
    expect(simulatedOutcomeFor({ phone: "+251911000003", amountMinor: 110_100 })).toBe(
      "payer_cancels",
    );
    const { provider, clock } = build({
      methods: [CARD],
      cardFormUrl: (ref) => `https://pay.test/${ref}`,
    });
    const declined = contractChargeInput("card", { phone: null, amountMinor: 110_300 });
    const action = await provider.createCharge(declined);
    expect(action).toMatchObject({
      kind: "redirect",
      url: `https://pay.test/${action.providerReference}`,
    });
    clock.advance(4);
    const result = await provider.verify({
      reference: declined.reference,
      providerReference: null,
    });
    expect(failureOf(result)).toEqual({ status: "cancelled", reason: "declined" });
    await expect(
      provider.createCharge(contractChargeInput("card", { phone: null, amountMinor: 110_500 })),
    ).rejects.toBeInstanceOf(ProviderUnavailableError);
  });

  it("refuses a phone-less charge for a method that pushes to a phone", async () => {
    const { provider } = build();
    await expect(
      provider.createCharge(contractChargeInput("telebirr", { phone: null })),
    ).rejects.toMatchObject({ reason: "invalid_input" });
  });

  it("refuses options it cannot run with", () => {
    expect(() => build({ promptSeconds: 10 })).toThrow(RangeError);
    expect(() => build({ answerAfterSeconds: 90 })).toThrow(RangeError);
    expect(() => build({ methods: [] })).toThrow(RangeError);
    expect(() => build({ webhookSecret: "" })).toThrow(RangeError);
  });
});
