import { z } from "zod";

/* Chapa API v2 `GET /v2/payments/methods`: the methods Chapa enabled for the business. */

export const ChapaPaymentMethodsApiResponseSchema = z.object({
  status: z.string(),
  message: z.string().optional(),
  data: z.array(z.unknown()),
});

export const ChapaPaymentMethodDataSchema = z
  .object({
    name: z.string().trim().min(1),
    slug: z.string().trim().min(1),
    is_mobile_money: z.boolean().nullish(),
    can_process_payments: z.boolean().nullish(),
    can_process_direct_charge: z.boolean().nullish(),
    supported_currencies: z
      .record(
        z.string(),
        z
          .object({
            countries: z
              .record(z.string(), z.object({ is_enabled: z.boolean().nullish() }).loose())
              .nullish(),
          })
          .loose(),
      )
      .nullish(),
  })
  .loose();

export interface ChapaPaymentMethod {
  /** Sent as `payment_method` in a direct charge, such as `telebirr`. */
  slug: string;
  name: string;
  isMobileMoney: boolean;
  canProcessPayments: boolean;
  canProcessDirectCharge: boolean;
  /** Currencies enabled in at least one country, such as `ETB`. */
  currencies: string[];
}

/** One entry of the list, or `null` when it has no usable name or slug. */
export function toChapaPaymentMethod(entry: unknown): ChapaPaymentMethod | null {
  const parsed = ChapaPaymentMethodDataSchema.safeParse(entry);
  if (!parsed.success) return null;
  const method = parsed.data;
  return {
    slug: method.slug,
    name: method.name,
    isMobileMoney: method.is_mobile_money ?? false,
    canProcessPayments: method.can_process_payments ?? false,
    canProcessDirectCharge: method.can_process_direct_charge ?? false,
    currencies: Object.entries(method.supported_currencies ?? {})
      .filter(([, currency]) =>
        Object.values(currency.countries ?? {}).some((country) => country.is_enabled === true),
      )
      .map(([code]) => code),
  };
}
