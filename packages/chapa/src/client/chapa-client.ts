import { ChapaConfigSchema, type ChapaConfig } from "../config";
import {
  ChapaDirectChargeApiResponseSchema,
  DirectChargeInputSchema,
  toDirectChargeAuthType,
  ValidateDirectChargeInputSchema,
  type DirectChargeInput,
  type DirectChargeResult,
  type ValidateDirectChargeInput,
} from "../types/direct-charge";
import {
  ChapaVerifyPaymentApiResponseSchema,
  type ChapaPaymentData,
  type VerifyPaymentResult,
} from "../types/payment";
import {
  ChapaPaymentMethodsApiResponseSchema,
  toChapaPaymentMethod,
  type ChapaPaymentMethod,
} from "../types/payment-methods";

/**
 * A call to Chapa that did not give a usable answer. `statusCode` is the
 * HTTP status, 0 when Chapa was not reached (network error or timeout), and
 * 200 when the answer could not be read. `code` is Chapa's v2 error code,
 * such as `INVALID_STATE`, when it sent one.
 */
export class ChapaApiError extends Error {
  readonly statusCode: number;
  readonly responseBody: unknown;
  readonly code: string | undefined;

  constructor(message: string, statusCode: number, responseBody?: unknown, code?: string) {
    super(message);
    this.name = "ChapaApiError";
    this.statusCode = statusCode;
    this.responseBody = responseBody;
    this.code = code;
  }
}

/**
 * Chapa API v2 over `fetch`: direct charge with a USSD prompt or a one-time
 * code, the code validation, verify and the payment methods list. Ported
 * from maya-flix `@etm/chapa` without hosted checkout and refunds.
 */
export class ChapaClient {
  private readonly config: ChapaConfig;

  constructor(config: ChapaConfig) {
    this.config = ChapaConfigSchema.parse(config);
  }

  /**
   * Starts a direct charge (`POST /payments/direct`). USSD methods push a
   * prompt to the phone; OTP methods need `validateDirectCharge` with the code.
   */
  async directCharge(input: DirectChargeInput): Promise<DirectChargeResult> {
    const validated = DirectChargeInputSchema.parse(input);
    const payload: Record<string, unknown> = {
      payment_method: validated.paymentMethod,
      amount: validated.amount,
      currency: validated.currency,
      merchant_reference: validated.merchantReference,
      customer: { phone_number: validated.phoneNumber },
    };
    if (validated.callbackUrl) payload.callback_url = validated.callbackUrl;
    if (validated.metadata) payload.metadata = validated.metadata;

    const response = await this.request("/payments/direct", {
      method: "POST",
      headers: { "Idempotency-Key": validated.idempotencyKey },
      body: JSON.stringify(payload),
    });
    const parsed = ChapaDirectChargeApiResponseSchema.safeParse(response);
    if (!parsed.success) {
      throw new ChapaApiError(
        `Failed to parse Chapa direct charge response: ${parsed.error.message}`,
        200,
        response,
      );
    }
    const data = parsed.data.data;
    return {
      authType: toDirectChargeAuthType(data.auth_type),
      rawAuthType: data.auth_type,
      chapaReference: data.chapa_reference,
      paymentStatus: data.payment_status ?? null,
      requestId: data.request_id ?? null,
      createdAt: data.created_at ?? null,
      expiresAt: data.expires_at ?? null,
      raw: response,
    };
  }

  /**
   * Confirms an OTP direct charge (`POST /payments/direct/validate`). Its
   * answer is Chapa's word only: the caller still verifies before it records
   * anything.
   */
  async validateDirectCharge(input: ValidateDirectChargeInput): Promise<VerifyPaymentResult> {
    const validated = ValidateDirectChargeInputSchema.parse(input);
    const response = await this.request("/payments/direct/validate", {
      method: "POST",
      body: JSON.stringify({
        reference: validated.reference,
        payment_method: validated.paymentMethod,
        otp: validated.otp,
      }),
    });
    return this.paymentIn(response, "direct charge validation");
  }

  /**
   * The payment methods enabled for the business (`GET /payments/methods`),
   * in Chapa's order. An entry that cannot be read is left out, so one odd
   * method does not hide the others.
   */
  async listPaymentMethods(): Promise<ChapaPaymentMethod[]> {
    const response = await this.request("/payments/methods", { method: "GET" });
    const parsed = ChapaPaymentMethodsApiResponseSchema.safeParse(response);
    if (!parsed.success) {
      throw new ChapaApiError(
        `Failed to parse Chapa payment methods response: ${parsed.error.message}`,
        200,
        response,
      );
    }
    return parsed.data.data
      .map(toChapaPaymentMethod)
      .filter((method): method is ChapaPaymentMethod => method !== null);
  }

  /** Reads a payment by Chapa's reference or ours (`GET /payments/{reference}/verify`). */
  async verifyPayment(reference: string): Promise<VerifyPaymentResult> {
    if (reference.trim() === "") {
      throw new TypeError("A reference is required to verify a payment");
    }
    const response = await this.request(
      `/payments/${encodeURIComponent(reference.trim())}/verify`,
      { method: "GET" },
    );
    return this.paymentIn(response, "verification");
  }

  private paymentIn(response: unknown, what: string): VerifyPaymentResult {
    const parsed = ChapaVerifyPaymentApiResponseSchema.safeParse(response);
    if (!parsed.success) {
      throw new ChapaApiError(
        `Failed to parse Chapa ${what} response: ${parsed.error.message}`,
        200,
        response,
      );
    }
    return toVerifyPaymentResult(parsed.data.data, response);
  }

  private async request(endpoint: string, init: RequestInit): Promise<unknown> {
    const url = `${this.config.baseUrl}${endpoint}`;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.config.secretKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(init.headers as Record<string, string> | undefined),
    };

    let response: Response;
    try {
      response = await fetch(url, {
        ...init,
        headers,
        signal: AbortSignal.timeout(this.config.timeoutMs),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new ChapaApiError(`Network request to Chapa failed: ${message}`, 0);
    }

    const text = await response.text();
    let body: unknown;
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      body = text;
    }

    const status = isRecord(body) ? body.status : undefined;
    if (!response.ok || status === "failed" || status === "error") {
      const message =
        isRecord(body) && typeof body.message === "string"
          ? body.message
          : `Chapa API responded with HTTP ${response.status}`;
      throw new ChapaApiError(message, response.status, body, errorCodeOf(body));
    }
    return body;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Chapa v2 errors carry `{ error: { code } }`, such as `INVALID_STATE`. */
function errorCodeOf(body: unknown): string | undefined {
  if (!isRecord(body) || !isRecord(body.error)) return undefined;
  return typeof body.error.code === "string" ? body.error.code : undefined;
}

/** The fields of a Chapa payment, as verify, validate and webhooks carry them. */
export function toVerifyPaymentResult(data: ChapaPaymentData, raw: unknown): VerifyPaymentResult {
  return {
    chapaReference: data.chapa_reference || null,
    merchantReference: data.merchant_reference || data.tx_ref || null,
    amount: data.amount ?? Number.NaN,
    currency: data.currency || "ETB",
    status: (data.status ?? "pending").toLowerCase(),
    paymentMethod: data.payment_method || null,
    serviceFee: data.service_fee ?? null,
    reason: data.reason || null,
    updatedAt: data.updated_at ?? null,
    meta: data.meta ?? null,
    raw,
  };
}

export function createChapaClient(config: ChapaConfig): ChapaClient {
  return new ChapaClient(config);
}
