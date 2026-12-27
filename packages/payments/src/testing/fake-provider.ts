import { assertChargeInput } from "../port/charge-input";
import {
  InvalidSignatureError,
  PaymentNotFoundError,
  PaymentRejectedError,
  ProviderUnavailableError,
} from "../port/errors";
import {
  paymentProviderId,
  type ChargeAction,
  type ChargeActionKind,
  type ChargeInput,
  type PaymentEvent,
  type PaymentMethod,
  type PaymentProvider,
  type PaymentRef,
  type PaymentResult,
  type RawWebhook,
} from "../port/types";

export type FakeActionKind = Exclude<ChargeActionKind, "otp">;
export type FakeOutcome = "succeeded" | "failed" | "cancelled";

export interface FakePaymentProviderOptions {
  /** Default `fake`. */
  readonly id?: string;
  readonly displayName?: string;
  /** The action a charge answers with. Default `ussd_push`. */
  readonly actionKind?: FakeActionKind;
  /** The method code answered with an `otp` action; `null`: the otp capability is unsupported. Default `null`. */
  readonly otpMethod?: string | null;
  /** Default `123456`; its length is the action's `otpLength`. */
  readonly otpCode?: string;
  /** When true, an unpaid charge can be closed. Default false. */
  readonly closeCheckout?: boolean;
  /** What `methods` lists. Default: unsupported. */
  readonly methods?: readonly PaymentMethod[];
  /** Default 90. */
  readonly chargeTimeoutSeconds?: number;
  /** Default 5. */
  readonly checkoutOpenMinutes?: number;
  readonly webhookSecret?: string;
  readonly now?: () => Date;
}

/** The header of the fake's keyed hash of the body. */
export const FAKE_SIGNATURE_HEADER = "x-fake-signature";

interface FakeCharge {
  readonly input: ChargeInput;
  readonly providerReference: string;
  readonly otp: boolean;
  status: PaymentResult["status"];
  feeMinor: number | null;
  settledAt: Date | null;
}

export interface FakePaymentProviderControl {
  /** The payer finishes (or abandons) the charge at the provider. */
  complete(ref: PaymentRef, outcome: FakeOutcome, options?: { feeMinor?: number }): void;
  /** A webhook, signed with the provider's secret, for the charge as it stands now. */
  signedWebhook(ref: PaymentRef): RawWebhook;
  /** The code the payer would receive for an `otp` charge. */
  otpCode(ref: PaymentRef): string;
  /** While true, every call throws `ProviderUnavailableError`. */
  setUnavailable(unavailable: boolean): void;
}

export interface FakePaymentProvider {
  readonly provider: PaymentProvider;
  readonly control: FakePaymentProviderControl;
}

/** FNV-1a: a stand-in for an HMAC, deterministic and keyed. */
function fakeSign(secret: string, body: string): string {
  let hash = 0x811c9dc5;
  for (const char of `${secret}.${body}`) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function bodyText(rawBody: string | Uint8Array): string {
  return typeof rawBody === "string" ? rawBody : new TextDecoder().decode(rawBody);
}

/**
 * An in-memory payment provider driven by its test control. It passes the
 * contract suite and is the reference for what an adapter must do. Never use
 * it outside tests: the simulated provider is the one for development.
 */
export function createFakePaymentProvider(
  options: FakePaymentProviderOptions = {},
): FakePaymentProvider {
  const id = paymentProviderId(options.id ?? "fake");
  const actionKind = options.actionKind ?? "ussd_push";
  const otpMethod = options.otpMethod ?? null;
  const otpCode = options.otpCode ?? "123456";
  const webhookSecret = options.webhookSecret ?? "fake-webhook-secret";
  const now = options.now ?? (() => new Date());
  let unavailable = false;
  let sequence = 0;
  const charges = new Map<string, FakeCharge>();

  const ensureAvailable = (): void => {
    if (unavailable) throw new ProviderUnavailableError(id, "The fake provider is down");
  };

  const find = (ref: PaymentRef): FakeCharge => {
    const charge = charges.get(ref.reference);
    if (
      charge === undefined ||
      (ref.providerReference !== null && ref.providerReference !== charge.providerReference)
    ) {
      throw new PaymentNotFoundError(id, ref.reference);
    }
    return charge;
  };

  const toResult = (charge: FakeCharge): PaymentResult => {
    const base = {
      provider: id,
      reference: charge.input.reference,
      providerReference: charge.providerReference,
      currency: charge.input.currency,
      method: charge.input.method,
    };
    switch (charge.status) {
      case "succeeded":
        return {
          ...base,
          status: "succeeded",
          amountMinor: charge.input.amountMinor,
          feeMinor: charge.feeMinor,
          settledAt: charge.settledAt ?? now(),
        };
      case "pending":
        return { ...base, status: "pending", amountMinor: charge.input.amountMinor };
      case "failed":
      case "cancelled":
        return {
          ...base,
          status: charge.status,
          amountMinor: charge.input.amountMinor,
          reason: charge.status === "failed" ? "insufficient_balance" : "declined",
          message: null,
        };
    }
  };

  const settle = (charge: FakeCharge, outcome: FakeOutcome, feeMinor: number | null): void => {
    if (charge.status !== "pending") return;
    charge.status = outcome;
    charge.feeMinor = outcome === "succeeded" ? feeMinor : null;
    charge.settledAt = outcome === "succeeded" ? now() : null;
  };

  const actionKinds: ChargeActionKind[] = otpMethod === null ? [actionKind] : [actionKind, "otp"];

  const provider: PaymentProvider = {
    id,
    displayName: options.displayName ?? "Fake provider",
    actionKinds,
    chargeTimeoutSeconds: options.chargeTimeoutSeconds ?? 90,
    checkoutOpenMinutes: options.checkoutOpenMinutes ?? 5,

    async createCharge(input): Promise<ChargeAction> {
      ensureAvailable();
      assertChargeInput(id, input);
      if (charges.has(input.reference)) {
        throw new PaymentRejectedError(id, "invalid_input", "This reference was used before");
      }
      sequence += 1;
      const providerReference = `${id}-${sequence}`;
      const otp = input.method === otpMethod;
      charges.set(input.reference, {
        input,
        providerReference,
        otp,
        status: "pending",
        feeMinor: null,
        settledAt: null,
      });
      if (otp) return { kind: "otp", providerReference, otpLength: otpCode.length };
      switch (actionKind) {
        case "ussd_push":
          return {
            kind: "ussd_push",
            providerReference,
            expiresAt: new Date(now().getTime() + provider.chargeTimeoutSeconds * 1_000),
          };
        case "payment_code":
          return { kind: "payment_code", providerReference, code: `PRN${sequence}` };
        case "redirect":
          return {
            kind: "redirect",
            providerReference,
            url: `https://pay.fake.test/${providerReference}`,
          };
      }
    },

    async verify(ref) {
      ensureAvailable();
      return toResult(find(ref));
    },

    parseWebhook(request): PaymentEvent {
      const signature = request.headers[FAKE_SIGNATURE_HEADER];
      const text = bodyText(request.rawBody);
      if (signature === undefined || signature !== fakeSign(webhookSecret, text)) {
        throw new InvalidSignatureError(id);
      }
      const body = JSON.parse(text) as { eventId: string; reference: string };
      const charge = find({ reference: body.reference, providerReference: null });
      return {
        provider: id,
        eventId: body.eventId,
        reference: charge.input.reference,
        providerReference: charge.providerReference,
        status: charge.status,
      };
    },

    otp:
      otpMethod === null
        ? { supported: false, reason: "The fake provider has no one-time code method" }
        : {
            supported: true,
            port: {
              async authorize(ref, code) {
                ensureAvailable();
                const charge = find(ref);
                if (!charge.otp) throw new PaymentRejectedError(id, "unsupported_method");
                if (charge.status !== "pending") return toResult(charge);
                if (code !== otpCode) throw new PaymentRejectedError(id, "invalid_code");
                settle(charge, "succeeded", null);
                return toResult(charge);
              },
            },
          },

    closeCheckout: options.closeCheckout
      ? {
          supported: true,
          port: {
            async close(ref) {
              ensureAvailable();
              const charge = find(ref);
              if (charge.status === "succeeded") {
                return { outcome: "too_late", result: toResult(charge) };
              }
              settle(charge, "cancelled", null);
              return { outcome: "closed" };
            },
          },
        }
      : { supported: false, reason: "The fake provider was made without closing charges" },

    methods:
      options.methods === undefined
        ? { supported: false, reason: "The fake provider was made without a method list" }
        : {
            supported: true,
            port: {
              async list() {
                ensureAvailable();
                return options.methods ?? [];
              },
            },
          },
  };

  const control: FakePaymentProviderControl = {
    complete(ref, outcome, completeOptions) {
      settle(find(ref), outcome, completeOptions?.feeMinor ?? null);
    },
    signedWebhook(ref) {
      const charge = find(ref);
      const rawBody = JSON.stringify({
        eventId: `${charge.providerReference}-${charge.status}`,
        reference: charge.input.reference,
      });
      return {
        headers: {
          "content-type": "application/json",
          [FAKE_SIGNATURE_HEADER]: fakeSign(webhookSecret, rawBody),
        },
        rawBody,
      };
    },
    otpCode(ref) {
      if (!find(ref).otp) throw new Error("Not an otp charge");
      return otpCode;
    },
    setUnavailable(value) {
      unavailable = value;
    },
  };

  return { provider, control };
}
