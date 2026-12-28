import {
  assertChargeInput,
  InvalidSignatureError,
  PaymentNotFoundError,
  paymentProviderId,
  PaymentRejectedError,
  ProviderBusyError,
  ProviderUnavailableError,
  type Capability,
  type ChargeAction,
  type ChargeActionKind,
  type ChargeInput,
  type OtpAuthorizationPort,
  type OtpPaymentRef,
  type PaymentEvent,
  type PaymentFailureReason,
  type PaymentMethod,
  type PaymentMethodsPort,
  type PaymentProvider,
  type PaymentRef,
  type PaymentResult,
  type PaymentStatus,
  type RawWebhook,
} from "@waldo/payments";

import { ChapaApiError, toVerifyPaymentResult, type ChapaClient } from "../client/chapa-client";
import {
  CHAPA_DIRECT_MERCHANT_REFERENCE_MAX,
  type DirectChargeResult,
} from "../types/direct-charge";
import { ChapaPaymentDataSchema, type VerifyPaymentResult } from "../types/payment";
import { CHAPA_SIGNATURE_HEADER, verifyWebhookSignature } from "../webhooks/verify";

export const CHAPA_PROVIDER_ID = paymentProviderId("chapa");

/** The `ChapaClient` calls the adapter makes. A `ChapaClient` satisfies it. */
export type ChapaAdapterClient = Pick<
  ChapaClient,
  "directCharge" | "validateDirectCharge" | "verifyPayment" | "listPaymentMethods"
>;

export interface ChapaAdapterOptions {
  readonly client: ChapaAdapterClient;
  /** The secret Chapa signs webhooks with. */
  readonly webhookSecret: string;
  /** Whole seconds after a charge starts until the app gives up on it (30 to 43,200). */
  readonly chargeTimeoutSeconds: number;
  /** Default `() => new Date()`. */
  readonly clock?: () => Date;
}

/** Digits in the code Chapa's OTP methods send (Chapa's documented example). */
export const CHAPA_OTP_LENGTH = 6;

/** How long a USSD prompt lasts when Chapa does not say (its example shows 5 min). */
const DEFAULT_PROMPT_MS = 5 * 60_000;
/** Nobody can approve a prompt in less, so a shorter time is taken for a wrong one. */
const MIN_PROMPT_MS = 60_000;

/** Timeout, too early, too many requests: they say nothing about what we asked for. */
const TRY_LATER: readonly number[] = [408, 425, 429];

/**
 * The Chapa adapter onto the payment port, ported from maya-flix's
 * `chapa.adapter.ts` without NestJS, hosted checkout and refunds. A charge
 * is a direct charge: Chapa answers with a USSD prompt or, for some wallets,
 * a one-time code (`otp` capability).
 *
 * Chapa API v2 amounts are already santim, so amounts pass through unchanged
 * and must be whole numbers: there is no ×100 tolerance. Whether a reported
 * amount includes Chapa's fee depends on who pays the fee in the merchant
 * settings, so settlement accepts the amount or the amount less the fee.
 */
export class ChapaPaymentProvider implements PaymentProvider {
  readonly id = CHAPA_PROVIDER_ID;
  readonly displayName = "Chapa";
  readonly actionKinds: readonly ChargeActionKind[] = ["ussd_push", "otp"];
  readonly chargeTimeoutSeconds: number;
  /** Chapa's documented `expires_at` of a prompt on the phone. */
  readonly checkoutOpenMinutes = DEFAULT_PROMPT_MS / 60_000;
  readonly otp: Capability<OtpAuthorizationPort> = {
    supported: true,
    port: { authorize: (ref, code) => this.authorize(ref, code) },
  };
  /** Chapa's v2 documentation says that cancelling a payment is not defined yet. */
  readonly closeCheckout = {
    supported: false,
    reason: "Chapa has no endpoint that cancels a payment",
  } as const;
  readonly methods: Capability<PaymentMethodsPort> = {
    supported: true,
    port: { list: () => this.directChargeMethods() },
  };
  private readonly clock: () => Date;

  constructor(private readonly options: ChapaAdapterOptions) {
    const seconds = options.chargeTimeoutSeconds;
    if (!Number.isInteger(seconds) || seconds < 30 || seconds > 43_200) {
      throw new RangeError("chargeTimeoutSeconds must be a whole number from 30 to 43200");
    }
    if (options.webhookSecret === "") throw new RangeError("The Chapa webhook secret is empty");
    this.chargeTimeoutSeconds = seconds;
    this.clock = options.clock ?? (() => new Date());
  }

  async createCharge(input: ChargeInput): Promise<ChargeAction> {
    assertChargeInput(this.id, input);
    if (input.reference.length > CHAPA_DIRECT_MERCHANT_REFERENCE_MAX) {
      throw new PaymentRejectedError(
        this.id,
        "invalid_input",
        `Chapa takes references of at most ${CHAPA_DIRECT_MERCHANT_REFERENCE_MAX} characters`,
      );
    }
    // Every Chapa direct charge pushes to a phone: a charge with none (a card) is refused.
    const phoneNumber = input.phone === null ? null : toChapaPhoneNumber(input.phone);
    if (phoneNumber === null) {
      throw new PaymentRejectedError(this.id, "invalid_input", "Use an Ethiopian mobile number");
    }
    try {
      const started = await this.options.client.directCharge({
        paymentMethod: input.method,
        amount: input.amountMinor,
        currency: input.currency,
        merchantReference: input.reference,
        // One charge per reference: a retry repeats the same key.
        idempotencyKey: `direct-${input.reference}`,
        phoneNumber,
        callbackUrl: input.callbackUrl ?? undefined,
        metadata: { ...input.metadata, merchantReference: input.reference },
      });
      if (started.authType === "otp") {
        return {
          kind: "otp",
          providerReference: started.chapaReference,
          otpLength: CHAPA_OTP_LENGTH,
        };
      }
      // USSD (and anything else Chapa may add): the payer approves on the phone.
      return {
        kind: "ussd_push",
        providerReference: started.chapaReference,
        expiresAt: this.promptExpiry(started),
      };
    } catch (error) {
      throw this.translate(error, input.reference);
    }
  }

  /**
   * When the prompt on the phone runs out. Only the time between Chapa's
   * `created_at` and `expires_at` counts: its clock can differ from ours. A
   * time that cannot be right becomes the usual five minutes, and a longer
   * one ends when the app stops waiting.
   */
  private promptExpiry({ createdAt, expiresAt }: DirectChargeResult): Date {
    const now = this.clock().getTime();
    const lasts = Date.parse(expiresAt ?? "") - (Date.parse(createdAt ?? "") || now);
    const ms =
      lasts >= MIN_PROMPT_MS
        ? Math.min(lasts, this.chargeTimeoutSeconds * 1_000)
        : DEFAULT_PROMPT_MS;
    return new Date(now + ms);
  }

  /** Confirms an OTP charge. Chapa's word only: the app still verifies. */
  private async authorize(ref: OtpPaymentRef, code: string): Promise<PaymentResult> {
    if (ref.providerReference === null || ref.providerReference === "") {
      throw new PaymentNotFoundError(this.id, ref.reference);
    }
    if (!/^\d{4,8}$/.test(code)) {
      throw new PaymentRejectedError(this.id, "invalid_code", "The payment code is 4-8 digits");
    }
    try {
      const validated = await this.options.client.validateDirectCharge({
        reference: ref.providerReference,
        paymentMethod: ref.method,
        otp: code,
      });
      return this.resultOf(validated, ref);
    } catch (error) {
      // Chapa documents no wrong-code error; any other 4xx on validate is
      // taken as a refused code, and the charge stays pending.
      if (
        error instanceof ChapaApiError &&
        error.statusCode >= 400 &&
        error.statusCode < 500 &&
        ![401, 403, 404, ...TRY_LATER].includes(error.statusCode)
      ) {
        throw new PaymentRejectedError(this.id, "invalid_code", error.message);
      }
      throw this.translate(error, ref.reference);
    }
  }

  async verify(ref: PaymentRef): Promise<PaymentResult> {
    // Chapa answers by its own reference most reliably; ours is the fallback.
    const candidates = [ref.providerReference, ref.reference].filter(
      (value, index, all): value is string =>
        typeof value === "string" && value !== "" && all.indexOf(value) === index,
    );
    let notFound: PaymentNotFoundError | null = null;
    for (const reference of candidates) {
      try {
        return this.resultOf(await this.options.client.verifyPayment(reference), ref);
      } catch (error) {
        const translated = this.translate(error, ref.reference);
        if (translated instanceof PaymentNotFoundError) {
          notFound = translated;
          continue;
        }
        throw translated;
      }
    }
    throw notFound ?? new PaymentNotFoundError(this.id, ref.reference);
  }

  /** What Chapa can charge directly in ETB for the business. */
  private async directChargeMethods(): Promise<readonly PaymentMethod[]> {
    try {
      const methods = await this.options.client.listPaymentMethods();
      return methods
        .filter(
          (method) =>
            method.canProcessPayments &&
            method.canProcessDirectCharge &&
            method.currencies.includes("ETB"),
        )
        .map((method) => ({
          code: method.slug,
          displayName: method.name,
          type: method.isMobileMoney ? "mobile_money" : "other",
        }));
    } catch (error) {
      throw this.translate(error, "");
    }
  }

  parseWebhook(request: RawWebhook): PaymentEvent | null {
    const check = verifyWebhookSignature(
      request.rawBody,
      request.headers[CHAPA_SIGNATURE_HEADER],
      this.options.webhookSecret,
    );
    if (!check.valid) throw new InvalidSignatureError(this.id, check.error);

    const text =
      typeof request.rawBody === "string"
        ? request.rawBody
        : new TextDecoder().decode(request.rawBody);
    const data = parsePayload(text);
    if (data === null) {
      throw new PaymentRejectedError(this.id, "invalid_input", "Unreadable Chapa webhook body");
    }
    // Payments, refunds and payouts share the address, and refund events are
    // named `payment.*` too, so `webhook_type` tells them apart. A refund made
    // at Chapa's dashboard changes nothing here (no refunds in the port).
    if (data.webhook_type && data.webhook_type !== "payment") return null;
    const payment = toVerifyPaymentResult(data, data);
    const reference = merchantReferenceOf(payment);
    if (reference === null) {
      throw new PaymentRejectedError(
        this.id,
        "invalid_input",
        "The Chapa webhook names no payment",
      );
    }
    // Amount and currency are not read here: the body only says which charge to verify.
    return {
      provider: this.id,
      reference,
      providerReference: payment.chapaReference,
      status: paymentStatusOf(payment.status),
      // Chapa sends no delivery id; the app de-duplicates by a hash of the body.
      eventId: null,
    };
  }

  /**
   * Maps a Chapa payment onto the neutral `PaymentResult`. A success must be
   * a positive whole number of santim in ETB, or this throws
   * `PaymentRejectedError('invalid_amount')`.
   */
  private resultOf(payment: VerifyPaymentResult, ref: PaymentRef): PaymentResult {
    if (payment.currency !== "ETB") {
      throw new PaymentRejectedError(
        this.id,
        "invalid_amount",
        `Chapa reported currency ${payment.currency}; only ETB is supported`,
      );
    }
    const base = {
      provider: this.id,
      reference: merchantReferenceOf(payment) ?? ref.reference,
      providerReference: payment.chapaReference ?? ref.providerReference,
      currency: "ETB" as const,
      method: payment.paymentMethod,
    };
    const status = paymentStatusOf(payment.status);
    const amount =
      Number.isSafeInteger(payment.amount) && payment.amount > 0 ? payment.amount : null;

    if (status === "succeeded") {
      if (amount === null) {
        throw new PaymentRejectedError(
          this.id,
          "invalid_amount",
          "Chapa reported an amount that is not a positive whole number of santim",
        );
      }
      const fee =
        payment.serviceFee !== null &&
        Number.isSafeInteger(payment.serviceFee) &&
        payment.serviceFee >= 0
          ? payment.serviceFee
          : null;
      const updated = new Date(payment.updatedAt ?? "");
      return {
        ...base,
        status,
        amountMinor: amount,
        feeMinor: fee,
        settledAt: Number.isNaN(updated.getTime()) ? this.clock() : updated,
      };
    }
    if (status === "pending") return { ...base, status, amountMinor: amount };
    return {
      ...base,
      status,
      amountMinor: amount,
      reason: failureReasonOf(payment),
      message: payment.reason ?? payment.status,
    };
  }

  private translate(error: unknown, reference: string): Error {
    if (error instanceof ChapaApiError) {
      const notFound =
        (error.statusCode === 404 && isChapasAnswer(error)) ||
        (error.statusCode === 400 && /not\s*found/i.test(error.message));
      if (notFound) return new PaymentNotFoundError(this.id, reference);
      if (error.statusCode === 429) {
        return new ProviderBusyError(this.id, error.message, { cause: error });
      }
      // 401/403: our key is wrong or in the wrong environment, not the payer's
      // fault. A success that we cannot read says nothing about the payment.
      if (
        error.statusCode === 0 ||
        // A 404 that is not Chapa's own, such as the page of a gateway in front of it.
        error.statusCode === 404 ||
        (error.statusCode < 400 && !refusedIn(error.responseBody)) ||
        error.statusCode >= 500 ||
        error.statusCode === 401 ||
        error.statusCode === 403 ||
        TRY_LATER.includes(error.statusCode)
      ) {
        return new ProviderUnavailableError(this.id, error.message, { cause: error });
      }
      return new PaymentRejectedError(this.id, "declined", error.message);
    }
    if (error instanceof Error && error.name === "ZodError") {
      return new PaymentRejectedError(this.id, "invalid_input", error.message);
    }
    if (error instanceof PaymentRejectedError) return error;
    return new ProviderUnavailableError(
      this.id,
      error instanceof Error ? error.message : String(error),
      { cause: error },
    );
  }
}

/** Chapa's errors are JSON with `status: error` or `failed`, and most have a code. */
const isChapasAnswer = ({ responseBody, code }: ChapaApiError): boolean =>
  refusedIn(responseBody) || code !== undefined;

/** Chapa can refuse with HTTP 200 and `status: failed` or `error` in the body. */
function refusedIn(body: unknown): boolean {
  const status = body && typeof body === "object" ? (body as { status?: unknown }).status : null;
  return status === "failed" || status === "error";
}

/**
 * Failed, blocked and anything unknown are `failed`: never a success. A
 * payment refunded since (at Chapa's dashboard) did succeed: the money was
 * taken.
 */
function paymentStatusOf(chapaStatus: string): PaymentStatus {
  switch (chapaStatus.toLowerCase()) {
    case "success":
    case "partially_refunded":
    case "fully_refunded":
    case "refunded":
      return "succeeded";
    case "pending":
    case "incomplete":
    case "auth_needed":
      return "pending";
    case "cancelled":
      return "cancelled";
    default:
      return "failed";
  }
}

/**
 * Chapa's answer has no reason code, only its status and sometimes its own
 * words, so the port's reason is read from those. Anything not recognised is
 * `other`.
 */
function failureReasonOf(payment: VerifyPaymentResult): PaymentFailureReason {
  if (payment.status === "expired") return "timed_out";
  const words = (payment.reason ?? "").toLowerCase();
  if (/insufficient|balance|not enough/.test(words)) return "insufficient_balance";
  if (/\bpin\b/.test(words)) return "wrong_pin";
  if (/time ?out|timed out|expired/.test(words)) return "timed_out";
  if (payment.status === "cancelled" || /cancel|declin|reject/.test(words)) return "declined";
  return "other";
}

/** Ours, unless Chapa echoes its own reference in its place; then the copy in `meta`. */
function merchantReferenceOf(payment: VerifyPaymentResult): string | null {
  const fromMeta = payment.meta?.merchantReference;
  if (payment.merchantReference && payment.merchantReference !== payment.chapaReference) {
    return payment.merchantReference;
  }
  if (typeof fromMeta === "string" && fromMeta !== "") return fromMeta;
  return payment.merchantReference;
}

/**
 * Chapa takes `251911000000`: country code, no `+`, no leading 0. Accepts the
 * local `0911000000` and `+251 911 000 000` forms; `null` for anything else.
 */
export function toChapaPhoneNumber(phone: string): string | null {
  const digits = phone.replace(/[\s\-()]/g, "").replace(/^\+/, "");
  if (!/^\d+$/.test(digits)) return null;
  if (/^251[79]\d{8}$/.test(digits)) return digits;
  if (/^0[79]\d{8}$/.test(digits)) return `251${digits.slice(1)}`;
  if (/^[79]\d{8}$/.test(digits)) return `251${digits}`;
  return null;
}

/** The flat v2 webhook body, or the older `{ event, data }` envelope. */
function parsePayload(body: string) {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return null;
  }
  if (json && typeof json === "object" && "data" in json) {
    const envelope = ChapaPaymentDataSchema.safeParse((json as { data: unknown }).data);
    if (envelope.success && (envelope.data.merchant_reference || envelope.data.chapa_reference)) {
      return envelope.data;
    }
  }
  const flat = ChapaPaymentDataSchema.safeParse(json);
  return flat.success ? flat.data : null;
}
