import { z } from "zod";

/*
 * Chapa API v2 `GET /v2/payments/{reference}/verify` and the payment fields
 * its webhooks carry. Amounts are santim.
 */

export const ChapaPaymentStatusSchema = z
  .enum([
    "success",
    "failed",
    "pending",
    "cancelled",
    "refunded",
    "incomplete",
    "partially_refunded",
    "fully_refunded",
    "auth_needed",
    "blocked",
    "expired",
  ])
  .or(z.string());

export type ChapaPaymentStatus = z.infer<typeof ChapaPaymentStatusSchema>;

const number = z
  .union([z.number(), z.string()])
  .transform((v) => (typeof v === "number" ? v : Number.parseFloat(v)));

const text = z
  .union([z.string(), z.boolean()])
  .transform((v) => (typeof v === "boolean" ? String(v) : v));

export const ChapaPaymentDataSchema = z
  .object({
    chapa_reference: z.string().nullish(),
    merchant_reference: z.string().nullish(),
    tx_ref: z.string().nullish(),
    amount: number.nullish(),
    currency: z.string().nullish(),
    // An answer or a webhook without a status says nothing about success.
    status: ChapaPaymentStatusSchema.nullish(),
    payment_method: text.nullish(),
    service_fee: number.nullish(),
    meta: z.record(z.string(), z.unknown()).nullish(),
    created_at: z.string().nullish(),
    updated_at: z.string().nullish(),
    webhook_type: z.string().nullish(),
    event: z.string().nullish(),
    reason: z.string().nullish(),
  })
  .loose();

export type ChapaPaymentData = z.infer<typeof ChapaPaymentDataSchema>;

export const ChapaVerifyPaymentApiResponseSchema = z.object({
  status: z.string(),
  message: z.string().optional(),
  data: ChapaPaymentDataSchema,
});

export interface VerifyPaymentResult {
  chapaReference: string | null;
  /** Ours, as Chapa echoes it; `null` when it does not. */
  merchantReference: string | null;
  /** In santim, as Chapa reports it; `NaN` when it reports none. */
  amount: number;
  currency: string;
  /** Lower-cased; only `success` (and the refunded ones) mean the money was taken. */
  status: string;
  paymentMethod: string | null;
  serviceFee: number | null;
  /** Chapa's words when the payment did not go through. */
  reason: string | null;
  updatedAt: string | null;
  meta: Record<string, unknown> | null;
  raw: unknown;
}
