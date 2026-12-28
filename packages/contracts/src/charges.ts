import { z } from "zod";
import { gatewayMethodSchema, paymentMethodSchema, paymentProviderSchema } from "./billing";
import { MAX_PRICE_SANTIM } from "./menu";

/**
 * Gateway charges (EPIC-04/D8, ARCH-006 §5): a push charge to the guest's
 * wallet, or a card form on the staff phone (DEC-0043), for one bill part.
 * It counts as paid only once the server has verified it with the provider.
 * Money is integer santim.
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
    /** The provider's card form; it opens on the staff phone and the guest enters the card. */
    z.object({ kind: z.literal("redirect"), url: z.string() }),
  ])
  .meta({ id: "ChargeAction" });
export type ChargeAction = z.infer<typeof chargeActionSchema>;

export const chargeSchema = z
  .object({
    id: z.uuid(),
    billPartId: z.uuid().nullable(),
    /**
     * The folio a folio charge pays (EPIC-06/D17); a charge has a part or a
     * folio. Sent only for a folio charge.
     */
    folioId: z.uuid().nullable().optional(),
    method: paymentMethodSchema,
    provider: paymentProviderSchema,
    /** Santim asked of the guest: the part's amount plus `tip`. */
    amount: z.int(),
    tip: z.int(),
    /** "09•••••123"; the full number is not kept. `null` for a card. */
    phoneMasked: z.string().nullable(),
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

/**
 * `POST /bill-parts/{id}/charges`. Telebirr and CBE Birr need the guest's
 * phone; a card takes none (its form opens on the staff phone, DEC-0043).
 */
export const startChargeSchema = z
  .object({
    method: gatewayMethodSchema,
    phone: guestPhoneSchema.optional(),
    tip: z
      .int("Enter the tip in whole santim")
      .nonnegative("The tip cannot be negative")
      .max(MAX_PRICE_SANTIM, "Enter a smaller tip")
      .optional(),
  })
  .superRefine((value, ctx) => {
    if (value.method === "card" && value.phone !== undefined) {
      ctx.addIssue({ code: "custom", path: ["phone"], message: "A card takes no phone number" });
    }
    if (value.method !== "card" && value.phone === undefined) {
      ctx.addIssue({ code: "custom", path: ["phone"], message: "Enter the guest's phone number" });
    }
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
