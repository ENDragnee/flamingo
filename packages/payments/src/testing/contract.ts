import { beforeEach, describe, expect, it } from "vitest";

import {
  InvalidSignatureError,
  PaymentNotFoundError,
  ProviderUnavailableError,
} from "../port/errors";
import {
  CHARGE_ACTION_KINDS,
  isPaymentProviderId,
  PAYMENT_FAILURE_REASONS,
  type ChargeAction,
  type ChargeInput,
  type PaymentProvider,
  type PaymentRef,
  type PaymentResult,
  type RawWebhook,
} from "../port/types";

export type ContractOutcome = "succeeded" | "failed" | "cancelled";

/** One provider with fresh state, plus the hooks the suite drives it with. */
export interface PaymentContractSubject {
  readonly provider: PaymentProvider;
  /** A method the provider charges with an action other than `otp`, for a phone that pays. */
  readonly method: string;
  /** The payer finishes (or abandons) the charge at the provider. */
  complete(ref: PaymentRef, outcome: ContractOutcome): Promise<void> | void;
  /** A correctly signed webhook for the charge as it stands now. */
  signedWebhook(ref: PaymentRef): Promise<RawWebhook> | RawWebhook;
  /** Required when `provider.otp.supported`; `null` otherwise. */
  readonly otp: {
    /** A method the provider answers with an `otp` action. */
    readonly method: string;
    validCode(ref: PaymentRef): Promise<string> | string;
  } | null;
  /** Makes every following call fail as an outage; `null` when the harness cannot. */
  readonly simulateOutage: (() => void) | null;
}

/** 1,100.00 ETB, in santim. */
export const CONTRACT_AMOUNT_MINOR = 110_000;

let referenceSequence = 0;

/** A valid charge for `method`. References are short enough for Chapa's 20 characters. */
export function contractChargeInput(
  method: string,
  overrides: Partial<ChargeInput> = {},
): ChargeInput {
  referenceSequence += 1;
  return {
    reference: `ct${Date.now().toString(36)}${referenceSequence.toString(36)}`,
    amountMinor: CONTRACT_AMOUNT_MINOR,
    currency: "ETB",
    method,
    phone: "+251911000000",
    expiresAt: new Date(Date.now() + 10 * 60_000),
    callbackUrl: "https://api.example.test/webhooks/payments",
    metadata: {},
    ...overrides,
  };
}

function refOf(input: ChargeInput, action: ChargeAction): PaymentRef {
  return { reference: input.reference, providerReference: action.providerReference };
}

/** The part of an action that tells the payer what to do is there and usable. */
function actionDetailsAreUsable(action: ChargeAction): boolean {
  switch (action.kind) {
    case "ussd_push":
      return action.expiresAt instanceof Date && !Number.isNaN(action.expiresAt.getTime());
    case "otp":
      return Number.isInteger(action.otpLength) && action.otpLength > 0;
    case "payment_code":
      return action.code.trim() !== "";
    case "redirect":
      return URL.canParse(action.url);
  }
}

function tamper(webhook: RawWebhook): RawWebhook {
  const rawBody =
    typeof webhook.rawBody === "string"
      ? `${webhook.rawBody} `
      : Uint8Array.from([...webhook.rawBody, 0x20]);
  return { headers: webhook.headers, rawBody };
}

/**
 * The shared payment contract. Every adapter runs it from its own test file,
 * against its provider faked at the HTTP layer; passing it is what "adding a
 * provider" means.
 */
export function describePaymentProviderContract(
  name: string,
  setup: () => Promise<PaymentContractSubject> | PaymentContractSubject,
): void {
  describe(`PaymentProvider contract: ${name}`, () => {
    let subject: PaymentContractSubject;
    let provider: PaymentProvider;

    beforeEach(async () => {
      subject = await setup();
      provider = subject.provider;
    });

    const charge = async (overrides: Partial<ChargeInput> = {}) => {
      const input = contractChargeInput(subject.method, overrides);
      const action = await provider.createCharge(input);
      return { input, action, ref: refOf(input, action) };
    };

    describe("identity and capabilities", () => {
      it("has a slug id and a display name", () => {
        expect(isPaymentProviderId(provider.id)).toBe(true);
        expect(provider.displayName.trim()).not.toBe("");
      });

      it("declares a non-empty set of known action kinds", () => {
        expect(provider.actionKinds.length).toBeGreaterThan(0);
        for (const kind of provider.actionKinds) expect(CHARGE_ACTION_KINDS).toContain(kind);
      });

      it("gives up on a charge after whole seconds, 30 s to 12 hours", () => {
        expect(Number.isInteger(provider.chargeTimeoutSeconds)).toBe(true);
        expect(provider.chargeTimeoutSeconds).toBeGreaterThanOrEqual(30);
        expect(provider.chargeTimeoutSeconds).toBeLessThanOrEqual(43_200);
      });

      it("says how long a charge can still be paid, in whole minutes, at most a day", () => {
        expect(Number.isInteger(provider.checkoutOpenMinutes)).toBe(true);
        expect(provider.checkoutOpenMinutes).toBeGreaterThanOrEqual(1);
        expect(provider.checkoutOpenMinutes).toBeLessThanOrEqual(1_440);
      });

      it("gives a reason for every unsupported capability", () => {
        const reasons = [provider.otp, provider.closeCheckout, provider.methods].flatMap(
          (capability) => (capability.supported ? [] : [capability.reason.trim()]),
        );
        expect(reasons).not.toContain("");
      });

      it("lists otp as an action kind exactly when the otp capability is supported", () => {
        expect(provider.actionKinds.includes("otp")).toBe(provider.otp.supported);
        expect(subject.otp !== null).toBe(provider.otp.supported);
      });
    });

    describe("createCharge", () => {
      it("answers with a declared action that names the provider's reference", async () => {
        const { action } = await charge();
        expect(provider.actionKinds).toContain(action.kind);
        expect(action.kind).not.toBe("otp");
        expect(action.providerReference.trim()).not.toBe("");
        expect(actionDetailsAreUsable(action)).toBe(true);
      });

      it("refuses a fractional, negative or zero amount before calling the provider", async () => {
        for (const amountMinor of [110_000.5, -1, 0, Number.MAX_SAFE_INTEGER + 2]) {
          await expect(
            provider.createCharge(contractChargeInput(subject.method, { amountMinor })),
          ).rejects.toMatchObject({ code: "rejected", reason: "invalid_amount" });
        }
      });

      it("refuses a phone that is not in international form", async () => {
        await expect(
          provider.createCharge(contractChargeInput(subject.method, { phone: "0911000000" })),
        ).rejects.toMatchObject({ code: "rejected", reason: "invalid_input" });
      });
    });

    describe("verify", () => {
      it("reports a new charge as pending", async () => {
        const { input, ref } = await charge();
        const result = await provider.verify(ref);
        expect(result.status).toBe("pending");
        expect(result.reference).toBe(input.reference);
        expect(result.provider).toBe(provider.id);
      });

      it("finds a charge by our reference alone", async () => {
        const { input } = await charge();
        const result = await provider.verify({
          reference: input.reference,
          providerReference: null,
        });
        expect(result.reference).toBe(input.reference);
      });

      it("reports the exact charged amount in minor units once succeeded", async () => {
        const { input, ref } = await charge();
        await subject.complete(ref, "succeeded");
        const result = await provider.verify(ref);
        expect(result).toMatchObject({
          status: "succeeded",
          amountMinor: input.amountMinor,
          currency: "ETB",
          settledAt: expect.any(Date),
        });
        const { settledAt, feeMinor } = result as Extract<PaymentResult, { status: "succeeded" }>;
        expect(Number.isNaN(settledAt.getTime())).toBe(false);
        expect(feeMinor === null || Number.isSafeInteger(feeMinor)).toBe(true);
      });

      it.each(["failed", "cancelled"] as const)(
        "reports a %s charge with one of the port's reasons",
        async (outcome) => {
          const { ref } = await charge();
          await subject.complete(ref, outcome);
          const result = await provider.verify(ref);
          expect(result.status).toBe(outcome);
          expect(PAYMENT_FAILURE_REASONS).toContain("reason" in result ? result.reason : null);
        },
      );

      it("throws PaymentNotFoundError for an unknown reference", async () => {
        await expect(
          provider.verify({ reference: "ctunknown", providerReference: null }),
        ).rejects.toBeInstanceOf(PaymentNotFoundError);
      });

      it("throws ProviderUnavailableError during an outage", async (context) => {
        if (subject.simulateOutage === null) return context.skip();
        const { ref } = await charge();
        subject.simulateOutage();
        await expect(provider.verify(ref)).rejects.toBeInstanceOf(ProviderUnavailableError);
      });

      it("throws ProviderUnavailableError when a charge cannot start during an outage", async (context) => {
        if (subject.simulateOutage === null) return context.skip();
        subject.simulateOutage();
        await expect(
          provider.createCharge(contractChargeInput(subject.method)),
        ).rejects.toBeInstanceOf(ProviderUnavailableError);
      });
    });

    describe("webhooks", () => {
      it("parses a signed webhook into a neutral event", async () => {
        const { input, ref } = await charge();
        await subject.complete(ref, "succeeded");
        const event = provider.parseWebhook(await subject.signedWebhook(ref));
        expect(event).toMatchObject({
          provider: provider.id,
          reference: input.reference,
          status: "succeeded",
        });
      });

      it("rejects an altered body", async () => {
        const { ref } = await charge();
        const webhook = tamper(await subject.signedWebhook(ref));
        expect(() => provider.parseWebhook(webhook)).toThrow(InvalidSignatureError);
      });

      it("rejects a webhook without signature headers", async () => {
        const { ref } = await charge();
        const webhook = await subject.signedWebhook(ref);
        expect(() => provider.parseWebhook({ headers: {}, rawBody: webhook.rawBody })).toThrow(
          InvalidSignatureError,
        );
      });

      it("accepts the body as bytes", async () => {
        const { input, ref } = await charge();
        const webhook = await subject.signedWebhook(ref);
        const rawBody =
          typeof webhook.rawBody === "string"
            ? new TextEncoder().encode(webhook.rawBody)
            : webhook.rawBody;
        const event = provider.parseWebhook({ headers: webhook.headers, rawBody });
        expect(event?.reference).toBe(input.reference);
      });
    });

    describe("close checkout capability", () => {
      it("ends an unpaid charge, and says so again when repeated", async (context) => {
        if (!provider.closeCheckout.supported) return context.skip();
        const { ref } = await charge();
        const { port } = provider.closeCheckout;
        expect(await port.close(ref)).toEqual({ outcome: "closed" });
        expect(["failed", "cancelled"]).toContain((await provider.verify(ref)).status);
        expect(await port.close(ref)).toEqual({ outcome: "closed" });
      });

      it("is too late once the payer has paid, and reports the exact amount", async (context) => {
        if (!provider.closeCheckout.supported) return context.skip();
        const { input, ref } = await charge();
        await subject.complete(ref, "succeeded");
        expect(await provider.closeCheckout.port.close(ref)).toMatchObject({
          outcome: "too_late",
          result: {
            status: "succeeded",
            reference: input.reference,
            amountMinor: input.amountMinor,
          },
        });
        expect((await provider.verify(ref)).status).toBe("succeeded");
      });

      it("throws PaymentNotFoundError for an unknown reference", async (context) => {
        if (!provider.closeCheckout.supported) return context.skip();
        await expect(
          provider.closeCheckout.port.close({ reference: "ctunknown", providerReference: null }),
        ).rejects.toBeInstanceOf(PaymentNotFoundError);
      });
    });

    describe("payment methods capability", () => {
      it("lists methods with a code of their own and a name", async (context) => {
        if (!provider.methods.supported) return context.skip();
        const methods = await provider.methods.port.list();
        expect(methods.length).toBeGreaterThan(0);
        expect(new Set(methods.map((m) => m.code)).size).toBe(methods.length);
        for (const method of methods) {
          expect(method.code.trim()).not.toBe("");
          expect(method.displayName.trim()).not.toBe("");
          expect(["mobile_money", "bank", "card", "other"]).toContain(method.type);
        }
      });

      it("throws ProviderUnavailableError during an outage", async (context) => {
        if (!provider.methods.supported || subject.simulateOutage === null) return context.skip();
        subject.simulateOutage();
        await expect(provider.methods.port.list()).rejects.toBeInstanceOf(ProviderUnavailableError);
      });
    });

    describe("otp capability", () => {
      const otpCharge = async () => {
        if (subject.otp === null) throw new Error("The harness must give otp hooks");
        const input = contractChargeInput(subject.otp.method);
        const action = await provider.createCharge(input);
        if (action.kind !== "otp") throw new Error("Expected an otp action");
        const ref = { ...refOf(input, action), method: subject.otp.method };
        return { input, action, ref, hooks: subject.otp };
      };

      it("answers an otp method with an otp action", async (context) => {
        if (!provider.otp.supported) return context.skip();
        const { action } = await otpCharge();
        expect(Number.isInteger(action.otpLength)).toBe(true);
        expect(action.otpLength).toBeGreaterThan(0);
        expect(action.providerReference).not.toBe("");
      });

      it("rejects a wrong code and leaves the charge pending", async (context) => {
        if (!provider.otp.supported) return context.skip();
        const { ref, hooks } = await otpCharge();
        const valid = await hooks.validCode(ref);
        const wrong =
          valid === "0".repeat(valid.length) ? "1".repeat(valid.length) : "0".repeat(valid.length);
        await expect(provider.otp.port.authorize(ref, wrong)).rejects.toMatchObject({
          code: "rejected",
          reason: "invalid_code",
        });
        expect((await provider.verify(ref)).status).toBe("pending");
      });

      it("pays the charge with the right code", async (context) => {
        if (!provider.otp.supported) return context.skip();
        const { input, ref, hooks } = await otpCharge();
        const result = await provider.otp.port.authorize(ref, await hooks.validCode(ref));
        expect(result).toMatchObject({ status: "succeeded", amountMinor: input.amountMinor });
        expect((await provider.verify(ref)).status).toBe("succeeded");
      });
    });
  });
}
