import { z } from "zod";

/*
 * Chapa API v2 direct charge:
 *   POST /v2/payments/direct           start a charge against a wallet's phone
 *   POST /v2/payments/direct/validate  confirm an OTP method with the code
 * Chapa documents no endpoint that sends a new code.
 */

/** Chapa caps `merchant_reference` at 20 characters on direct charge. */
export const CHAPA_DIRECT_MERCHANT_REFERENCE_MAX = 20;

export const DirectChargeInputSchema = z.object({
  /** Chapa's method slug, such as `telebirr` (`GET /v2/payments/methods`). */
  paymentMethod: z.string().trim().min(1),
  /** Whole santim; Chapa's minimum is 100. */
  amount: z.int().min(100, "Chapa direct charge needs at least 100 santim"),
  currency: z.literal("ETB"),
  merchantReference: z.string().min(1).max(CHAPA_DIRECT_MERCHANT_REFERENCE_MAX),
  /** Sent as `Idempotency-Key`; reuse it when retrying the same charge. */
  idempotencyKey: z.string().min(1).max(255),
  /** International form without `+`, such as `251911000000`. */
  phoneNumber: z.string().regex(/^\d{9,15}$/, "Phone number must be 9-15 digits, no +"),
  callbackUrl: z.url().optional(),
  metadata: z.record(z.string(), z.string()).optional(),
});

export type DirectChargeInput = z.input<typeof DirectChargeInputSchema>;

export const ChapaDirectChargeApiResponseSchema = z.object({
  status: z.string(),
  message: z.string().optional(),
  data: z
    .object({
      auth_type: z.string(),
      chapa_reference: z.string().min(1),
      payment_status: z.string().nullish(),
      request_id: z.string().nullish(),
      created_at: z.string().nullish(),
      expires_at: z.string().nullish(),
    })
    .loose(),
});

/** How the payer approves the charge: a prompt on the phone, or a code typed into our app. */
export type DirectChargeAuthType = "ussd" | "otp" | "other";

export interface DirectChargeResult {
  authType: DirectChargeAuthType;
  /** Chapa's `auth_type` as sent, for logs. */
  rawAuthType: string;
  chapaReference: string;
  paymentStatus: string | null;
  requestId: string | null;
  /** When the charge started and when its prompt runs out, as Chapa sent them. */
  createdAt: string | null;
  expiresAt: string | null;
  raw: unknown;
}

export const ValidateDirectChargeInputSchema = z.object({
  /** The `chapa_reference` the charge started with. */
  reference: z.string().min(1),
  paymentMethod: z.string().trim().min(1),
  otp: z.string().regex(/^\d{4,8}$/, "The payment code is 4-8 digits"),
});

export type ValidateDirectChargeInput = z.input<typeof ValidateDirectChargeInputSchema>;

export function toDirectChargeAuthType(value: string): DirectChargeAuthType {
  const normalized = value.trim().toLowerCase();
  if (normalized === "ussd") return "ussd";
  if (normalized === "otp") return "otp";
  return "other";
}
