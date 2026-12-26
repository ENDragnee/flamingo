import type { PaymentProviderId } from "./types";

/**
 * Typed payment errors. Adapters translate their provider's failures into
 * these, so callers branch on `code` and never on vendor messages or HTTP
 * statuses.
 */
export type PaymentErrorCode =
  | "provider_unavailable"
  | "invalid_signature"
  | "not_found"
  | "rejected";

/**
 * Why a call was turned away. `invalid_amount`: not a positive whole number
 * of minor units, or the wrong currency. `invalid_input`: a reference, phone
 * or other field the provider cannot take. `invalid_code`: a wrong one-time
 * code. `unsupported_method`: the provider cannot charge that method.
 * `declined`: the provider refused the charge for its own reasons.
 */
export type PaymentRejectionReason =
  | "invalid_amount"
  | "invalid_input"
  | "invalid_code"
  | "unsupported_method"
  | "declined";

export abstract class PaymentProviderError extends Error {
  abstract readonly code: PaymentErrorCode;
  /** True when the same call may succeed later. */
  abstract readonly retryable: boolean;
  readonly provider: PaymentProviderId;

  protected constructor(provider: PaymentProviderId, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
    this.provider = provider;
  }
}

/**
 * The provider could not be reached, timed out or answered with a server
 * error. After it, a charge may or may not have started: verify before
 * starting another.
 */
export class ProviderUnavailableError extends PaymentProviderError {
  readonly code = "provider_unavailable" as const;
  readonly retryable = true;

  // Public, where the base constructor is protected.
  // oxlint-disable-next-line no-useless-constructor
  constructor(provider: PaymentProviderId, message: string, options?: ErrorOptions) {
    super(provider, message, options);
  }
}

/**
 * The provider turned the call away because we ask too often. Unlike after
 * any other `ProviderUnavailableError`, it certainly did nothing.
 */
export class ProviderBusyError extends ProviderUnavailableError {}

/** A webhook was unsigned, signed with the wrong secret, altered, or too old. */
export class InvalidSignatureError extends PaymentProviderError {
  readonly code = "invalid_signature" as const;
  readonly retryable = false;

  constructor(provider: PaymentProviderId, message = "Webhook signature is missing or invalid") {
    super(provider, message);
  }
}

/** The provider does not know the charge reference. */
export class PaymentNotFoundError extends PaymentProviderError {
  readonly code = "not_found" as const;
  readonly retryable = false;
  readonly reference: string;

  constructor(provider: PaymentProviderId, reference: string) {
    super(provider, `Payment "${reference}" not found`);
    this.reference = reference;
  }
}

/** The provider or the port refused the request; nothing was charged. */
export class PaymentRejectedError extends PaymentProviderError {
  readonly code = "rejected" as const;
  readonly retryable = false;
  readonly reason: PaymentRejectionReason;

  constructor(provider: PaymentProviderId, reason: PaymentRejectionReason, message?: string) {
    super(provider, message ?? `Payment request rejected: ${reason}`);
    this.reason = reason;
  }
}

export function isPaymentProviderError(error: unknown): error is PaymentProviderError {
  return error instanceof PaymentProviderError;
}
