import { z } from "zod";
import { gatewayMethodSchema, paymentMethodSchema, paymentProviderSchema } from "./billing";
import { MAX_PRICE_SANTIM } from "./menu";

/**
 * Gateway charges (EPIC-04/D8, ARCH-006 §5): a push charge to the guest's
 * wallet for one bill part. It counts as paid only once the server has
 * verified it with the provider. Money is integer santim.
 */

const when = z.iso.datetime({ offset: true });

export const chargeStatusSchema = z
  .enum(["pending", "succeeded", "declined", "failed", "expired", "cancelled"])
  .meta({ id: "ChargeStatus" });
export type ChargeStatus = z.infer<typeof chargeStatusSchema>;

/** Why a charge did not go through, as staff are told (spec "Guest declines"). */
export const chargeFailureSchema = z
  .enum([
    "declined_by_guest",
    "wrong_pin",
    "insufficient_balance",
    "timed_out",
    "provider_unavailable",
    "other",
  ])
  .meta({ id: "ChargeFailure" });
export type ChargeFailure = z.infer<typeof chargeFailureSchema>;

/** What the guest must do to pay, while the charge waits. */
export const chargeActionSchema = z
  .discriminatedUnion("kind", [
    /** A prompt on the guest's phone; they approve it with their PIN. */
    z.object({ kind: z.literal("ussd_push") }),
    /** The guest got a one-time code and types it on the staff phone. */
    z.object({ kind: z.literal("otp"), length: z.int() }),
    /** The guest enters this code in their bank or wallet app (YagoutPay's CBE-MB PRN). */
    z.object({ kind: z.literal("payment_code"), code: z.string() }),
  ])
  .meta({ id: "ChargeAction" });
export type ChargeAction = z.infer<typeof chargeActionSchema>;

export const chargeSchema = z
  .object({
    id: z.uuid(),
    billPartId: z.uuid().nullable(),
    method: paymentMethodSchema,
    provider: paymentProviderSchema,
    /** Santim asked of the guest: the part's amount plus `tip`. */
    amount: z.int(),
    tip: z.int(),
    /** "09•••••123"; the full number is not kept. */
    phoneMasked: z.string(),
    status: chargeStatusSchema,
    failure: chargeFailureSchema.nullable(),
    /** What the guest must do; `null` once the charge is over. */
    action: chargeActionSchema.nullable(),
    /** The provider's reference once it succeeded. */
    providerRef: z.string().nullable(),
    createdAt: when,
    expiresAt: when,
    settledAt: when.nullable(),
  })
  .meta({ id: "Charge" });
export type ChargeView = z.infer<typeof chargeSchema>;

/**
 * An Ethiopian mobile number: 09… or 07…, or the same with 251 or +251 in
 * front. Spaces and dashes are ignored.
 */
export const guestPhoneSchema = z
  .string()
  .transform((value) => value.replace(/[\s-]/g, ""))
  .pipe(
    z
      .string()
      .regex(/^(?:\+?251|0)[79]\d{8}$/, "Enter the guest's phone number, such as 0911 234 567"),
  );

/** `POST /bill-parts/{id}/charges`. */
export const startChargeSchema = z
  .object({
    method: gatewayMethodSchema,
    phone: guestPhoneSchema,
    tip: z
      .int("Enter the tip in whole santim")
      .nonnegative("The tip cannot be negative")
      .max(MAX_PRICE_SANTIM, "Enter a smaller tip")
      .optional(),
  })
  .meta({ id: "StartCharge" });
export type StartCharge = z.infer<typeof startChargeSchema>;

/** `POST /charges/{id}/otp`: the code the guest received. */
export const authorizeChargeSchema = z
  .object({
    code: z
      .string()
      .trim()
      .regex(/^\d{4,8}$/, "Enter the code the guest received"),
  })
  .meta({ id: "AuthorizeCharge" });
export type AuthorizeCharge = z.infer<typeof authorizeChargeSchema>;
