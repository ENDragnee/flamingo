import { z } from "zod";

/*
 * YagoutPay checkout API (https://portal.yagoutpay.com/docs). Successes are
 * `{ success: true, data }`; failures `{ success: false, error, message }`
 * with a snake_case `error` code. Only the fields the docs name are read; the
 * rest is kept in `raw`.
 */

/** YagoutPay caps `requestId` at 128 characters. */
export const YAGOUTPAY_REQUEST_ID_MAX = 128;

export const YAGOUTPAY_SESSION_STATUSES = [
  "open",
  "pending",
  "completed",
  "failed",
  "expired",
  "cancelled",
] as const;

/** Only `completed` is paid. */
export type YagoutPaySessionStatus = (typeof YAGOUTPAY_SESSION_STATUSES)[number];

const amount = z.union([z.number(), z.string()]);

export const TokenResponseSchema = z
  .object({
    token_type: z.string().optional(),
    access_token: z.string().min(1),
    expires_in: z.number().positive(),
    expires_at: z.string().nullish(),
  })
  .loose();

export const SessionDataSchema = z
  .object({
    sessionId: z.string().min(1),
    requestId: z.string().nullish(),
    amount: amount.nullish(),
    currency: z.string().nullish(),
    status: z.string(),
    checkoutUrl: z.string().nullish(),
    expiresAt: z.string().nullish(),
    secondsRemaining: z.number().nullish(),
    paymentMethod: z.string().nullish(),
    fee: amount.nullish(),
    paidAt: z.string().nullish(),
    completedAt: z.string().nullish(),
    updatedAt: z.string().nullish(),
    failureReason: z.string().nullish(),
    message: z.string().nullish(),
  })
  .loose();

export const PayDataSchema = z
  .object({
    status: z.string().nullish(),
    /** `CBE-MB`: the PRN the payer enters in their bank app. */
    paymentCode: z.string().nullish(),
    /** `MASTERCARD`: the card form to open. */
    formUrl: z.string().nullish(),
  })
  .loose();

export interface CreateSessionInput {
  /** Our reference, at most 128 characters; the same one gives back the same open session. */
  readonly requestId: string;
  /** Whole santim; sent as decimal ETB, at least 1 ETB. */
  readonly amountSantim: number;
  readonly successUrl: string;
  readonly failUrl: string;
  readonly cancelUrl: string;
  /**
   * `0912345678` or `251912345678`; `null` for a card (`MASTERCARD`), which
   * takes no phone, and then it is not sent.
   */
  readonly customerPhone: string | null;
  /** At most 500 characters. */
  readonly description?: string;
}

export interface YagoutPaySession {
  readonly sessionId: string;
  readonly requestId: string | null;
  /** Whole santim, `null` when absent or not a whole number of santim. */
  readonly amountSantim: number | null;
  readonly currency: string;
  /** Lower-cased; one of `YAGOUTPAY_SESSION_STATUSES`, or what YagoutPay adds later. */
  readonly status: string;
  readonly paymentMethod: string | null;
  readonly feeSantim: number | null;
  readonly expiresAt: string | null;
  readonly secondsRemaining: number | null;
  /** When it was paid, if YagoutPay says (`paidAt`, `completedAt` or `updatedAt`). */
  readonly paidAt: string | null;
  readonly failureReason: string | null;
  readonly raw: unknown;
}

export interface PayInput {
  /** A method code, such as `TELEBIRR`, `CBE-MB`, `DASHEN-SUPERAPP` or `MASTERCARD`. */
  readonly paymentMethod: string;
  /** `null` for `MASTERCARD`, which takes no phone; then it is not sent. */
  readonly customerPhone: string | null;
}

export interface PayResult {
  /** Lower-cased; usually `pending`. */
  readonly status: string | null;
  readonly paymentCode: string | null;
  readonly formUrl: string | null;
  readonly raw: unknown;
}
