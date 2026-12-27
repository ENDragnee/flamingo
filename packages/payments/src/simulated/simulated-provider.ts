import { createHmac, timingSafeEqual } from "node:crypto";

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
  type PaymentStatus,
  type RawWebhook,
} from "../port/types";

/**
 * How a simulated charge ends, as the push-charge flows of a real wallet do:
 * the payer approves it, enters a wrong PIN too many times, has too little
 * balance, cancels on their phone, never answers, or the gateway cannot be
 * reached when the charge starts.
 */
export type SimulatedOutcome =
  | "succeeds"
  | "wrong_pin"
  | "low_balance"
  | "payer_cancels"
  | "no_answer"
  | "gateway_down";

/**
 * The default choice of outcome: by the last digit of the payer's phone. Any
 * other digit succeeds. A charge with no phone (a card form) goes by the
 * last digit of its amount in whole units instead (`simulatedOutcomeFor`).
 */
export const SIMULATED_OUTCOME_BY_LAST_DIGIT: Readonly<Record<string, SimulatedOutcome>> = {
  "1": "wrong_pin",
  "2": "low_balance",
  "3": "payer_cancels",
  "4": "no_answer",
  "5": "gateway_down",
};

export function simulatedOutcomeOf(phone: string): SimulatedOutcome {
  return SIMULATED_OUTCOME_BY_LAST_DIGIT[phone.at(-1) ?? ""] ?? "succeeds";
}

/**
 * The default outcome of a charge: by its phone's last digit, or, with no
 * phone, by the last digit of the amount in whole units (110,100 santim is
 * 1,101 ETB: a wrong PIN, which a card form reports as a refused card).
 */
export function simulatedOutcomeFor(
  input: Pick<ChargeInput, "phone" | "amountMinor">,
): SimulatedOutcome {
  return simulatedOutcomeOf(input.phone ?? String(Math.floor(input.amountMinor / 100)));
}

/** One method the simulated provider charges, and what the payer is asked to do. */
export interface SimulatedMethod extends PaymentMethod {
  /** `redirect`: a card form (`cardFormUrl`); it is the one action that takes no phone. */
  readonly action: ChargeActionKind;
}

export interface SimulatedProviderOptions {
  /** Default `simulated`. */
  readonly id?: string;
  /** Default `Simulated`. */
  readonly displayName?: string;
  /** The only source of time: every status is read from it. */
  readonly clock: () => Date;
  /**
   * How long the prompt on the payer's phone waits, in whole seconds; also
   * the provider's `chargeTimeoutSeconds`. A charge with no answer by then
   * fails as `timed_out`.
   */
  readonly promptSeconds: number;
  /** When the simulated payer answers, in whole seconds after the start; less than `promptSeconds`. */
  readonly answerAfterSeconds: number;
  /** What it charges; at least one. */
  readonly methods: readonly SimulatedMethod[];
  /** The secret its webhooks are signed with. */
  readonly webhookSecret: string;
  /** The code an `otp` method sends. Default `123456`. */
  readonly otpCode?: string;
  /** Default `simulatedOutcomeFor`, by the phone's last digit or the amount's. */
  readonly outcomeFor?: (input: ChargeInput) => SimulatedOutcome;
  /**
   * The form a `redirect` method answers with. Default
   * `https://simulated.invalid/card/<providerReference>`, a host that never
   * resolves: the charge ends by the clock, whatever the form shows.
   */
  readonly cardFormUrl?: (providerReference: string) => string;
}

/** The header that carries the hex HMAC-SHA256 of the raw body. */
export const SIMULATED_SIGNATURE_HEADER = "x-simulated-signature";

interface SimulatedCharge {
  readonly input: ChargeInput;
  readonly providerReference: string;
  readonly action: SimulatedMethod["action"];
  readonly startedAt: Date;
  readonly outcome: Exclude<SimulatedOutcome, "gateway_down">;
  /** Set by `authorize` with the right code, for an `otp` method. */
  authorizedAt: Date | null;
  /** Set by `closeCheckout` while the charge was pending. */
  closedAt: Date | null;
  /** Set by the test control, which overrides the clock. */
  forced: Exclude<PaymentStatus, "pending"> | null;
}

export interface SimulatedProviderControl {
  /** Ends the charge now as given, whatever its outcome and the clock say. */
  complete(ref: PaymentRef, outcome: "succeeded" | "failed" | "cancelled"): void;
  /** A webhook, signed with the provider's secret, for the charge as it stands now. */
  signedWebhook(ref: PaymentRef): RawWebhook;
  /** The code the payer would receive for an `otp` charge. */
  otpCode(ref: PaymentRef): string;
  /** While true, every call throws `ProviderUnavailableError`. */
  setUnavailable(unavailable: boolean): void;
}

export interface SimulatedProvider {
  readonly provider: PaymentProvider;
  readonly control: SimulatedProviderControl;
}

const FAILURES = {
  wrong_pin: { status: "failed", reason: "wrong_pin", message: "Wrong PIN three times" },
  low_balance: {
    status: "failed",
    reason: "insufficient_balance",
    message: "Not enough balance in the wallet",
  },
  payer_cancels: { status: "cancelled", reason: "declined", message: "Cancelled on the phone" },
  no_answer: { status: "failed", reason: "timed_out", message: "No answer on the phone in time" },
} as const;

function hmac(secret: string, body: string | Uint8Array): Buffer {
  return createHmac("sha256", secret).update(body).digest();
}

/**
 * A payment provider with no network, for development, demos and end-to-end
 * tests. Everything follows from the injected clock: a charge stays pending
 * until the payer answers `answerAfterSeconds` after the start, then ends as
 * its outcome says; with no answer it fails as `timed_out` once
 * `promptSeconds` are over. It passes the same contract tests as the real
 * adapters, and its webhooks are signed, so an app handles them on the same
 * route as any other provider's.
 */
export function createSimulatedProvider(options: SimulatedProviderOptions): SimulatedProvider {
  const id = paymentProviderId(options.id ?? "simulated");
  const { clock, promptSeconds, answerAfterSeconds, webhookSecret } = options;
  if (!Number.isInteger(promptSeconds) || promptSeconds < 30 || promptSeconds > 43_200) {
    throw new RangeError("promptSeconds must be a whole number from 30 to 43200");
  }
  if (
    !Number.isInteger(answerAfterSeconds) ||
    answerAfterSeconds < 0 ||
    answerAfterSeconds >= promptSeconds
  ) {
    throw new RangeError("answerAfterSeconds must be a whole number below promptSeconds");
  }
  if (options.methods.length === 0) throw new RangeError("The simulated provider needs a method");
  if (webhookSecret === "") throw new RangeError("The simulated provider needs a webhook secret");
  const otpCode = options.otpCode ?? "123456";
  const outcomeFor = options.outcomeFor ?? simulatedOutcomeFor;
  const cardFormUrl =
    options.cardFormUrl ??
    ((providerReference: string) =>
      `https://simulated.invalid/card/${encodeURIComponent(providerReference)}`);
  const methods = new Map(options.methods.map((method) => [method.code, method]));
  const charges = new Map<string, SimulatedCharge>();
  let unavailable = false;
  let sequence = 0;

  const ensureAvailable = (): void => {
    if (unavailable) throw new ProviderUnavailableError(id, "The simulated gateway is down");
  };

  const find = (ref: PaymentRef): SimulatedCharge => {
    const charge = charges.get(ref.reference);
    if (
      charge === undefined ||
      (ref.providerReference !== null && ref.providerReference !== charge.providerReference)
    ) {
      throw new PaymentNotFoundError(id, ref.reference);
    }
    return charge;
  };

  const at = (charge: SimulatedCharge, seconds: number): Date =>
    new Date(charge.startedAt.getTime() + seconds * 1_000);

  const resultOf = (charge: SimulatedCharge): PaymentResult => {
    const base = {
      provider: id,
      reference: charge.input.reference,
      providerReference: charge.providerReference,
      currency: charge.input.currency,
      method: charge.input.method,
    };
    const succeeded = (settledAt: Date): PaymentResult => ({
      ...base,
      status: "succeeded",
      amountMinor: charge.input.amountMinor,
      feeMinor: null,
      settledAt,
    });
    const ended = (failure: (typeof FAILURES)[keyof typeof FAILURES]): PaymentResult => ({
      ...base,
      status: failure.status,
      amountMinor: charge.input.amountMinor,
      reason: failure.reason,
      message: failure.message,
    });

    switch (charge.forced) {
      case "succeeded":
        return succeeded(charge.startedAt);
      case "failed":
        return ended(FAILURES.low_balance);
      case "cancelled":
        return ended(FAILURES.payer_cancels);
      case null:
        break;
    }
    if (charge.closedAt !== null) {
      return {
        ...base,
        status: "cancelled",
        amountMinor: charge.input.amountMinor,
        reason: "other",
        message: "Closed by the merchant",
      };
    }
    const now = clock().getTime();
    const answered =
      charge.action === "otp"
        ? charge.authorizedAt
        : charge.outcome === "no_answer"
          ? null
          : at(charge, answerAfterSeconds);
    if (answered !== null && answered.getTime() <= now) {
      return charge.outcome === "succeeds" || charge.outcome === "no_answer"
        ? succeeded(answered)
        : ended(FAILURES[charge.outcome]);
    }
    if (now >= at(charge, promptSeconds).getTime()) return ended(FAILURES.no_answer);
    return { ...base, status: "pending", amountMinor: charge.input.amountMinor };
  };

  const actionKinds = [...new Set(options.methods.map((method) => method.action))];

  const provider: PaymentProvider = {
    id,
    displayName: options.displayName ?? "Simulated",
    actionKinds,
    chargeTimeoutSeconds: promptSeconds,
    checkoutOpenMinutes: Math.ceil(promptSeconds / 60),

    async createCharge(input): Promise<ChargeAction> {
      ensureAvailable();
      assertChargeInput(id, input);
      const method = methods.get(input.method);
      if (method === undefined) {
        throw new PaymentRejectedError(
          id,
          "unsupported_method",
          `No simulated method ${input.method}`,
        );
      }
      if (method.action !== "redirect" && input.phone === null) {
        throw new PaymentRejectedError(id, "invalid_input", `${method.displayName} needs a phone`);
      }
      const outcome = outcomeFor(input);
      if (outcome === "gateway_down") {
        throw new ProviderUnavailableError(id, "The simulated gateway did not reach the wallet");
      }
      if (charges.has(input.reference)) {
        throw new PaymentRejectedError(id, "invalid_input", "This reference was used before");
      }
      sequence += 1;
      const charge: SimulatedCharge = {
        input,
        // Built from the caller's reference, not from `sequence`: the counter
        // restarts with the process, while the caller keeps provider
        // references unique across restarts (a stored reference is unique).
        providerReference: `SIM-${input.reference}`,
        action: method.action,
        startedAt: clock(),
        outcome,
        authorizedAt: null,
        closedAt: null,
        forced: null,
      };
      charges.set(input.reference, charge);
      const { providerReference } = charge;
      switch (method.action) {
        case "ussd_push":
          return { kind: "ussd_push", providerReference, expiresAt: at(charge, promptSeconds) };
        case "otp":
          return { kind: "otp", providerReference, otpLength: otpCode.length };
        case "payment_code":
          return {
            kind: "payment_code",
            providerReference,
            code: String(4_000_000_000 + sequence),
          };
        case "redirect":
          return { kind: "redirect", providerReference, url: cardFormUrl(providerReference) };
      }
    },

    async verify(ref) {
      ensureAvailable();
      return resultOf(find(ref));
    },

    parseWebhook(request): PaymentEvent {
      const signature = request.headers[SIMULATED_SIGNATURE_HEADER]?.trim() ?? "";
      if (!/^[a-f0-9]{64}$/i.test(signature)) throw new InvalidSignatureError(id);
      if (!timingSafeEqual(Buffer.from(signature, "hex"), hmac(webhookSecret, request.rawBody))) {
        throw new InvalidSignatureError(id);
      }
      const text =
        typeof request.rawBody === "string"
          ? request.rawBody
          : new TextDecoder().decode(request.rawBody);
      const body = JSON.parse(text) as {
        id: string;
        reference: string;
        providerReference: string;
        status: PaymentStatus;
      };
      return {
        provider: id,
        eventId: body.id,
        reference: body.reference,
        providerReference: body.providerReference,
        status: body.status,
      };
    },

    otp: actionKinds.includes("otp")
      ? {
          supported: true,
          port: {
            async authorize(ref, code) {
              ensureAvailable();
              const charge = find(ref);
              if (charge.action !== "otp") {
                throw new PaymentRejectedError(id, "unsupported_method", "Not an otp charge");
              }
              const result = resultOf(charge);
              if (result.status !== "pending") return result;
              if (code !== otpCode) throw new PaymentRejectedError(id, "invalid_code");
              charge.authorizedAt = clock();
              return resultOf(charge);
            },
          },
        }
      : { supported: false, reason: "No simulated method answers with a one-time code" },

    closeCheckout: {
      supported: true,
      port: {
        async close(ref) {
          ensureAvailable();
          const charge = find(ref);
          const result = resultOf(charge);
          if (result.status === "succeeded") return { outcome: "too_late", result };
          if (result.status === "pending") charge.closedAt = clock();
          return { outcome: "closed" };
        },
      },
    },

    methods: {
      supported: true,
      port: {
        async list() {
          ensureAvailable();
          return options.methods.map(({ code, displayName, type }) => ({
            code,
            displayName,
            type,
          }));
        },
      },
    },
  };

  const control: SimulatedProviderControl = {
    complete(ref, outcome) {
      const charge = find(ref);
      if (resultOf(charge).status === "pending") charge.forced = outcome;
    },
    signedWebhook(ref) {
      const charge = find(ref);
      const { status } = resultOf(charge);
      const rawBody = JSON.stringify({
        id: `${charge.providerReference}-${status}`,
        reference: charge.input.reference,
        providerReference: charge.providerReference,
        status,
      });
      return {
        headers: {
          "content-type": "application/json",
          [SIMULATED_SIGNATURE_HEADER]: hmac(webhookSecret, rawBody).toString("hex"),
        },
        rawBody,
      };
    },
    otpCode(ref) {
      if (find(ref).action !== "otp") throw new Error("Not an otp charge");
      return otpCode;
    },
    setUnavailable(value) {
      unavailable = value;
    },
  };

  return { provider, control };
}
