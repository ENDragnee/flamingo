/**
 * Provider-neutral payment types. Nothing here names a vendor: each adapter
 * maps its provider's shapes (Chapa, YagoutPay, the simulated provider) onto
 * these.
 *
 * Money is always an exact integer count of minor units (santim for ETB).
 * There is no ×100 tolerance: an amount either matches or it does not.
 *
 * The port covers one kind of payment: a charge started by staff, pushed to
 * the payer's wallet or bank app with their phone number, or, for a card, a
 * form the payer fills in on the staff device (no phone). A charge counts as
 * paid only once the server has asked the provider itself (`verify`); what a
 * webhook or a device says is never enough.
 */

declare const providerIdBrand: unique symbol;

/** A lowercase slug such as `chapa`. Created only through `paymentProviderId`. */
export type PaymentProviderId = string & { readonly [providerIdBrand]: "PaymentProviderId" };

const PROVIDER_ID_PATTERN = /^[a-z][a-z0-9-]{1,31}$/;

export function paymentProviderId(value: string): PaymentProviderId {
  if (!PROVIDER_ID_PATTERN.test(value)) {
    throw new TypeError(
      `Invalid payment provider id "${value}": expected a lowercase slug matching ${PROVIDER_ID_PATTERN.source}`,
    );
  }
  return value as PaymentProviderId;
}

export function isPaymentProviderId(value: string): value is PaymentProviderId {
  return PROVIDER_ID_PATTERN.test(value);
}

export type Currency = "ETB";

/** What the app asks the provider to charge. */
export interface ChargeInput {
  /**
   * Our reference for the charge, unique per charge; the provider echoes it
   * back, and `verify` finds the charge by it. A retry of the same charge
   * repeats the same reference. Adapters refuse one longer than their
   * provider allows (Chapa: 20 characters).
   */
  readonly reference: string;
  /** The exact amount to charge, in minor units: a positive safe integer. */
  readonly amountMinor: number;
  readonly currency: Currency;
  /**
   * The provider's own code for the wallet or bank to charge (Chapa
   * `telebirr`, YagoutPay `TELEBIRR`). The app maps its methods onto these.
   */
  readonly method: string;
  /**
   * The payer's phone, in international form with `+` (`+251911234567`).
   * Adapters convert it to what their provider takes and refuse anything
   * else with `PaymentRejectedError('invalid_input')`. `null` for a method
   * that takes no phone, such as a card form; an adapter whose method needs
   * one refuses it with `invalid_input`.
   */
  readonly phone: string | null;
  /**
   * When the app gives up on the charge: its stored creation time plus
   * `chargeTimeoutSeconds`. An adapter that can set an expiry at its provider
   * derives it from this value, never from the current time, so a retry
   * repeats the same request.
   */
  readonly expiresAt: Date;
  /** Where the provider sends its webhook for this charge, when it takes one per charge. */
  readonly callbackUrl: string | null;
  /** Passed through to the provider where it keeps any; never read back to settle. */
  readonly metadata: Readonly<Record<string, string>>;
}

/** What the payer must do to pay, while the charge waits. */
export type ChargeAction =
  /** A prompt on the payer's phone, approved with their PIN. */
  | {
      readonly kind: "ussd_push";
      readonly providerReference: string;
      /** When the prompt runs out, by our clock. */
      readonly expiresAt: Date;
    }
  /** The payer got a one-time code, typed into the staff device (`otp` capability). */
  | {
      readonly kind: "otp";
      readonly providerReference: string;
      readonly otpLength: number;
    }
  /** A code the payer enters in their bank or wallet app (YagoutPay's `CBE-MB` PRN). */
  | {
      readonly kind: "payment_code";
      readonly providerReference: string;
      readonly code: string;
    }
  /** A page the payer opens to pay (a card form). */
  | {
      readonly kind: "redirect";
      readonly providerReference: string;
      readonly url: string;
    };

export type ChargeActionKind = ChargeAction["kind"];

export const CHARGE_ACTION_KINDS = [
  "ussd_push",
  "otp",
  "payment_code",
  "redirect",
] as const satisfies readonly ChargeActionKind[];

/** Identifies one charge. The app routes by the provider id it stored with the charge. */
export interface PaymentRef {
  readonly reference: string;
  /** The provider's own reference, once `createCharge` answered with one. */
  readonly providerReference: string | null;
}

export type PaymentStatus = "succeeded" | "failed" | "cancelled" | "pending";

/**
 * Why a charge did not go through, as each adapter maps its provider's words.
 * `declined`: the payer refused or cancelled the prompt. `unavailable`: the
 * provider could not reach the payer's wallet. `other`: anything else; the
 * provider's own words are in `message`.
 */
export type PaymentFailureReason =
  | "declined"
  | "wrong_pin"
  | "insufficient_balance"
  | "timed_out"
  | "unavailable"
  | "other";

export const PAYMENT_FAILURE_REASONS = [
  "declined",
  "wrong_pin",
  "insufficient_balance",
  "timed_out",
  "unavailable",
  "other",
] as const satisfies readonly PaymentFailureReason[];

interface PaymentResultBase {
  readonly provider: PaymentProviderId;
  readonly reference: string;
  readonly providerReference: string | null;
  readonly currency: Currency;
  /** The provider's code for how the payer paid, when it reports one. Never used to settle. */
  readonly method: string | null;
}

/** The provider's view of a charge, read server to server. */
export type PaymentResult =
  | (PaymentResultBase & {
      readonly status: "succeeded";
      readonly amountMinor: number;
      /** The provider's fee, when it reports one. */
      readonly feeMinor: number | null;
      readonly settledAt: Date;
    })
  | (PaymentResultBase & {
      readonly status: "pending";
      readonly amountMinor: number | null;
    })
  | (PaymentResultBase & {
      readonly status: "failed" | "cancelled";
      readonly amountMinor: number | null;
      readonly reason: PaymentFailureReason;
      /** The provider's own words, for logs; never shown as they are. */
      readonly message: string | null;
    });

/**
 * What an authentic webhook says: which charge, and how the provider says it
 * stands. It carries no amount, because nothing settles on the body: the app
 * verifies with the provider first.
 */
export interface PaymentEvent extends PaymentRef {
  readonly provider: PaymentProviderId;
  /** The provider's event or delivery id, for de-duplication, when it sends one. */
  readonly eventId: string | null;
  readonly status: PaymentStatus;
}

/** The raw HTTP webhook. Header names are lowercase. A `Buffer` is a `Uint8Array`. */
export interface RawWebhook {
  readonly headers: Readonly<Record<string, string | undefined>>;
  readonly rawBody: string | Uint8Array;
}

/** An optional provider feature. The compiler forces the unsupported branch. */
export type Capability<P> =
  | { readonly supported: true; readonly port: P }
  | { readonly supported: false; readonly reason: string };

/** A charge that answered with an `otp` action, with the method it was started with. */
export type OtpPaymentRef = PaymentRef & { readonly method: string };

/**
 * Completes a charge that answered with an `otp` action. A successful
 * `authorize` is the provider's word only: the app still verifies before it
 * records a payment.
 */
export interface OtpAuthorizationPort {
  /** A wrong code throws `PaymentRejectedError('invalid_code')`; the charge stays pending. */
  authorize(ref: OtpPaymentRef, code: string): Promise<PaymentResult>;
}

/**
 * What closing a charge led to. `closed`: nobody paid it and nobody can any
 * more. `too_late`: the provider had already taken the money, or is taking it
 * now; `result` is its view.
 */
export type CheckoutCloseResult =
  | { readonly outcome: "closed" }
  | { readonly outcome: "too_late"; readonly result: PaymentResult };

/** Ends an unpaid charge at the provider, so that it cannot be paid later. */
export interface CheckoutClosePort {
  /**
   * Safe to repeat: a charge already closed, or that ended unpaid, is
   * `closed`. Throws `PaymentNotFoundError` for a reference the provider does
   * not know. After any other error the charge may still be open.
   */
  close(ref: PaymentRef): Promise<CheckoutCloseResult>;
}

/** One wallet or bank the provider can charge. */
export interface PaymentMethod {
  /** The provider's own code, sent back as `ChargeInput.method`. */
  readonly code: string;
  readonly displayName: string;
  readonly type: "mobile_money" | "bank" | "card" | "other";
}

/** Lists what the provider can charge now, in its own order. */
export interface PaymentMethodsPort {
  list(): Promise<readonly PaymentMethod[]>;
}

/** The one port every payment adapter implements. */
export interface PaymentProvider {
  readonly id: PaymentProviderId;
  readonly displayName: string;
  /** Every action kind `createCharge` may answer with. Never empty. */
  readonly actionKinds: readonly ChargeActionKind[];
  /**
   * Whole seconds after a charge starts until the app gives up on it, 30 to
   * 43,200 (12 hours). Stored with each charge as `expiresAt`, so a new value
   * counts for new charges only.
   */
  readonly chargeTimeoutSeconds: number;
  /**
   * Whole minutes after a charge starts during which the provider may still
   * take the money, 1 to 1,440. It can be longer than our timeout: without
   * `closeCheckout`, a charge the app ended is verified again until this time
   * is over, and a late success settles like any other.
   */
  readonly checkoutOpenMinutes: number;
  /**
   * Starts the charge. Throws `PaymentRejectedError` (`invalid_amount`,
   * `invalid_input`, `unsupported_method`, `declined`) when nothing was
   * started, and `ProviderUnavailableError` when the provider could not be
   * reached, after which the charge may or may not exist there.
   */
  createCharge(input: ChargeInput): Promise<ChargeAction>;
  /** Throws `PaymentNotFoundError` for a reference the provider does not know. */
  verify(ref: PaymentRef): Promise<PaymentResult>;
  /**
   * Throws `InvalidSignatureError` unless the webhook is authentic. `null` for
   * an authentic webhook about something else than a charge (a payout, a
   * refund made at the provider's dashboard): it is acknowledged and changes
   * nothing.
   */
  parseWebhook(request: RawWebhook): PaymentEvent | null;
  readonly otp: Capability<OtpAuthorizationPort>;
  readonly closeCheckout: Capability<CheckoutClosePort>;
  readonly methods: Capability<PaymentMethodsPort>;
}
