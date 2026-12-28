import {
  assertChargeInput,
  InvalidSignatureError,
  PaymentNotFoundError,
  paymentProviderId,
  PaymentRejectedError,
  ProviderBusyError,
  ProviderUnavailableError,
  type ChargeAction,
  type ChargeActionKind,
  type ChargeInput,
  type PaymentEvent,
  type PaymentFailureReason,
  type PaymentProvider,
  type PaymentRef,
  type PaymentResult,
  type PaymentStatus,
  type RawWebhook,
} from "@waldo/payments";

import { YagoutPayApiError, type YagoutPayClient } from "../client/yagoutpay-client";
import { YAGOUTPAY_REQUEST_ID_MAX, type YagoutPaySession } from "../types";
import {
  verifyYagoutPaySignature,
  YAGOUTPAY_DELIVERY_HEADER,
  YAGOUTPAY_SIGNATURE_HEADER,
  YAGOUTPAY_SIGNATURE_TOLERANCE_SECONDS,
} from "../webhooks/signature";

export const YAGOUTPAY_PROVIDER_ID = paymentProviderId("yagoutpay");

/** The `YagoutPayClient` calls the adapter makes. A `YagoutPayClient` satisfies it. */
export type YagoutPayAdapterClient = Pick<
  YagoutPayClient,
  "createSession" | "pay" | "getSessionByRequestId"
>;

export interface YagoutPayAdapterOptions {
  readonly client: YagoutPayAdapterClient;
  /** The `whsec_…` secret YagoutPay signs webhooks with. */
  readonly webhookSecret: string;
  /** Whole seconds after a charge starts until the app gives up on it (30 to 43,200). */
  readonly chargeTimeoutSeconds: number;
  /**
   * Where YagoutPay sends a browser after a checkout; required by its API,
   * though a push charge opens none (a card form does). Absolute https URLs.
   */
  readonly returnUrls: {
    readonly successUrl: string;
    readonly failUrl: string;
    readonly cancelUrl: string;
  };
  /** Shown on YagoutPay's side, at most 500 characters. */
  readonly description?: string;
  /** Default `() => new Date()`; also the clock of the signature window. */
  readonly clock?: () => Date;
  /** Default 300, YagoutPay's documented window. */
  readonly signatureToleranceSeconds?: number;
}

/** YagoutPay's documented life of an unpaid checkout session. */
const SESSION_OPEN_MINUTES = 10;

/**
 * The YagoutPay adapter onto the payment port, written from YagoutPay's
 * public docs. A charge is a checkout session with our reference as its
 * `requestId`, then its direct pay with the method and the payer's phone.
 * The answer is a push to the phone (`TELEBIRR`, `DASHEN-SUPERAPP`), a PRN
 * the payer enters in their bank app (`CBE-MB`), or a card form
 * (`MASTERCARD`, which takes no phone: a charge with none sends none, and a
 * method that needs one is refused by YagoutPay as `invalid_input`). Only `completed` is paid. YagoutPay cannot close a session
 * or refund, so a charge the app ended can still be paid until the session
 * expires.
 */
export class YagoutPayPaymentProvider implements PaymentProvider {
  readonly id = YAGOUTPAY_PROVIDER_ID;
  readonly displayName = "YagoutPay";
  readonly actionKinds: readonly ChargeActionKind[] = ["ussd_push", "payment_code", "redirect"];
  readonly chargeTimeoutSeconds: number;
  readonly checkoutOpenMinutes = SESSION_OPEN_MINUTES;
  readonly otp = {
    supported: false,
    reason: "YagoutPay's direct pay asks for no one-time code",
  } as const;
  readonly closeCheckout = {
    supported: false,
    reason: "YagoutPay has no endpoint that cancels a checkout session",
  } as const;
  readonly methods = {
    supported: false,
    reason: "YagoutPay lists its methods only on a checkout session",
  } as const;
  private readonly clock: () => Date;
  private readonly tolerance: number;

  constructor(private readonly options: YagoutPayAdapterOptions) {
    const seconds = options.chargeTimeoutSeconds;
    if (!Number.isInteger(seconds) || seconds < 30 || seconds > 43_200) {
      throw new RangeError("chargeTimeoutSeconds must be a whole number from 30 to 43200");
    }
    if (options.webhookSecret === "") throw new RangeError("The YagoutPay webhook secret is empty");
    this.chargeTimeoutSeconds = seconds;
    this.clock = options.clock ?? (() => new Date());
    this.tolerance = options.signatureToleranceSeconds ?? YAGOUTPAY_SIGNATURE_TOLERANCE_SECONDS;
  }

  async createCharge(input: ChargeInput): Promise<ChargeAction> {
    assertChargeInput(this.id, input);
    if (input.amountMinor < 100) {
      throw new PaymentRejectedError(this.id, "invalid_amount", "YagoutPay charges at least 1 ETB");
    }
    if (input.reference.length > YAGOUTPAY_REQUEST_ID_MAX) {
      throw new PaymentRejectedError(
        this.id,
        "invalid_input",
        `YagoutPay takes request ids of at most ${YAGOUTPAY_REQUEST_ID_MAX} characters`,
      );
    }
    const customerPhone = input.phone === null ? null : toYagoutPayPhone(input.phone);
    if (input.phone !== null && customerPhone === null) {
      throw new PaymentRejectedError(this.id, "invalid_input", "Use an Ethiopian mobile number");
    }
    let session: YagoutPaySession;
    try {
      // The same requestId gives back the same open session, so a retry is safe.
      session = await this.options.client.createSession({
        requestId: input.reference,
        amountSantim: input.amountMinor,
        ...this.options.returnUrls,
        customerPhone,
        ...(this.options.description === undefined
          ? {}
          : { description: this.options.description }),
      });
    } catch (error) {
      throw this.translate(error, input.reference);
    }
    if (session.amountSantim !== null && session.amountSantim !== input.amountMinor) {
      // An open session from an earlier request with this id, for another amount.
      throw new PaymentRejectedError(
        this.id,
        "invalid_input",
        "YagoutPay holds a session for this reference with another amount",
      );
    }
    const expiresAt = this.promptExpiry(session);
    try {
      const paid = await this.options.client.pay(session.sessionId, {
        paymentMethod: input.method,
        customerPhone,
      });
      const providerReference = session.sessionId;
      if (paid.paymentCode !== null) {
        return { kind: "payment_code", providerReference, code: paid.paymentCode };
      }
      if (paid.formUrl !== null) return { kind: "redirect", providerReference, url: paid.formUrl };
      return { kind: "ussd_push", providerReference, expiresAt };
    } catch (error) {
      // A retry while the first pay is still starting: it is under way.
      if (error instanceof YagoutPayApiError && error.code === "payment_in_progress") {
        return { kind: "ussd_push", providerReference: session.sessionId, expiresAt };
      }
      throw this.translate(error, input.reference);
    }
  }

  /** The session's own time left, at most the app's timeout. */
  private promptExpiry(session: YagoutPaySession): Date {
    const left = session.secondsRemaining;
    const seconds =
      left !== null && Number.isFinite(left) && left > 0
        ? Math.min(left, this.chargeTimeoutSeconds)
        : this.chargeTimeoutSeconds;
    return new Date(this.clock().getTime() + seconds * 1_000);
  }

  async verify(ref: PaymentRef): Promise<PaymentResult> {
    let session: YagoutPaySession;
    try {
      session = await this.options.client.getSessionByRequestId(ref.reference);
    } catch (error) {
      throw this.translate(error, ref.reference);
    }
    return this.resultOf(session, ref);
  }

  private resultOf(session: YagoutPaySession, ref: PaymentRef): PaymentResult {
    if (session.currency !== "ETB") {
      throw new PaymentRejectedError(
        this.id,
        "invalid_amount",
        `YagoutPay reported currency ${session.currency}; only ETB is supported`,
      );
    }
    const base = {
      provider: this.id,
      reference: session.requestId ?? ref.reference,
      providerReference: session.sessionId,
      currency: "ETB" as const,
      method: session.paymentMethod,
    };
    const status = statusOf(session.status);
    const amountMinor =
      session.amountSantim !== null && session.amountSantim > 0 ? session.amountSantim : null;
    switch (status) {
      case "succeeded": {
        if (amountMinor === null) {
          throw new PaymentRejectedError(
            this.id,
            "invalid_amount",
            "YagoutPay reported an amount that is not a whole number of santim",
          );
        }
        const paidAt = new Date(session.paidAt ?? "");
        return {
          ...base,
          status,
          amountMinor,
          feeMinor: session.feeSantim,
          settledAt: Number.isNaN(paidAt.getTime()) ? this.clock() : paidAt,
        };
      }
      case "pending":
        return { ...base, status, amountMinor };
      case "failed":
      case "cancelled":
        return {
          ...base,
          status,
          amountMinor,
          reason: failureReasonOf(session),
          message: session.failureReason ?? session.status,
        };
    }
  }

  parseWebhook(request: RawWebhook): PaymentEvent | null {
    const check = verifyYagoutPaySignature(
      request.rawBody,
      request.headers[YAGOUTPAY_SIGNATURE_HEADER],
      { secret: this.options.webhookSecret, now: this.clock(), toleranceSeconds: this.tolerance },
    );
    if (!check.valid) throw new InvalidSignatureError(this.id, check.error);

    const text =
      typeof request.rawBody === "string"
        ? request.rawBody
        : new TextDecoder().decode(request.rawBody);
    let body: {
      id?: unknown;
      type?: unknown;
      data?: { requestId?: unknown; sessionId?: unknown; status?: unknown };
    };
    try {
      body = JSON.parse(text) as typeof body;
    } catch {
      throw new PaymentRejectedError(this.id, "invalid_input", "Unreadable YagoutPay webhook body");
    }
    const type = typeof body.type === "string" ? body.type : "";
    // Refund, dispute and B2C events share the address; they change no charge here.
    if (!type.startsWith("payment.") && !type.startsWith("checkout.")) return null;
    const requestId = body.data?.requestId;
    if (typeof requestId !== "string" || requestId === "") {
      throw new PaymentRejectedError(this.id, "invalid_input", "The webhook names no requestId");
    }
    const sessionId = body.data?.sessionId;
    const delivery = request.headers[YAGOUTPAY_DELIVERY_HEADER];
    return {
      provider: this.id,
      reference: requestId,
      providerReference: typeof sessionId === "string" && sessionId !== "" ? sessionId : null,
      status: eventStatusOf(type, body.data?.status),
      eventId: typeof body.id === "string" && body.id !== "" ? body.id : (delivery ?? null),
    };
  }

  private translate(error: unknown, reference: string): Error {
    if (error instanceof PaymentRejectedError) return error;
    if (!(error instanceof YagoutPayApiError)) {
      return new ProviderUnavailableError(
        this.id,
        error instanceof Error ? error.message : String(error),
        { cause: error },
      );
    }
    const { statusCode, code, message } = error;
    if (statusCode === 404 && code === "not_found") {
      return new PaymentNotFoundError(this.id, reference);
    }
    if (statusCode === 429 || code === "rate_limited") {
      return new ProviderBusyError(this.id, message, { cause: error });
    }
    switch (code) {
      case "unsupported_method":
        return new PaymentRejectedError(this.id, "unsupported_method", message);
      case "invalid_mobile":
      case "customer_phone_required":
      case "validation_error":
        return new PaymentRejectedError(this.id, "invalid_input", message);
      case "terminal":
      case "expired":
        return new PaymentRejectedError(this.id, "declined", message);
    }
    // Not reached, timed out, a server error, a gateway's 404, our keys or
    // account set up wrongly (401, 403 ip_not_allowed or direct_api_not_allowed),
    // or an answer we cannot read: nothing about the payer.
    if (
      statusCode === 0 ||
      statusCode === 200 ||
      statusCode >= 500 ||
      statusCode === 401 ||
      statusCode === 403 ||
      statusCode === 404 ||
      statusCode === 408
    ) {
      return new ProviderUnavailableError(this.id, message, { cause: error });
    }
    return new PaymentRejectedError(this.id, "declined", message);
  }
}

/** Only `completed` is paid; an unknown status is pending, never a success. */
function statusOf(status: string): PaymentStatus {
  switch (status) {
    case "completed":
      return "succeeded";
    case "failed":
    case "expired":
      return "failed";
    case "cancelled":
      return "cancelled";
    default:
      return "pending";
  }
}

/** A webhook's claim; the app verifies before it acts on it. */
function eventStatusOf(type: string, status: unknown): PaymentStatus {
  if (typeof status === "string" && status !== "") return statusOf(status.toLowerCase());
  if (type === "payment.succeeded" || type === "checkout.completed") return "succeeded";
  if (type === "payment.failed") return "failed";
  if (type === "checkout.cancelled") return "cancelled";
  return "pending";
}

/**
 * YagoutPay documents no failure reason field, so the port's reason is read
 * from the status and any words it sends. Anything not recognised is `other`.
 */
function failureReasonOf(session: YagoutPaySession): PaymentFailureReason {
  if (session.status === "expired") return "timed_out";
  const words = (session.failureReason ?? "").toLowerCase();
  if (/insufficient|balance|not enough/.test(words)) return "insufficient_balance";
  if (/\bpin\b/.test(words)) return "wrong_pin";
  if (/time ?out|timed out|expired/.test(words)) return "timed_out";
  if (session.status === "cancelled" || /cancel|declin|reject/.test(words)) return "declined";
  return "other";
}

/**
 * YagoutPay takes `0912345678` or `251912345678`. Accepts those and
 * `+251912345678`, with spaces or dashes; `null` for anything else.
 */
export function toYagoutPayPhone(phone: string): string | null {
  const digits = phone.replace(/[\s\-()]/g, "").replace(/^\+/, "");
  if (/^251[79]\d{8}$/.test(digits)) return digits;
  if (/^0[79]\d{8}$/.test(digits)) return `251${digits.slice(1)}`;
  return null;
}
