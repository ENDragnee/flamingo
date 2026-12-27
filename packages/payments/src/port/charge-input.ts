import { PaymentRejectedError } from "./errors";
import type { ChargeInput, PaymentProviderId } from "./types";

/** `+` and 8 to 15 digits, the first not 0 (E.164). */
const INTERNATIONAL_PHONE = /^\+[1-9]\d{7,14}$/;

/**
 * Refuses what no provider may be asked to charge: an amount that is not a
 * positive safe integer of minor units, a currency other than ETB, a blank
 * reference or method, or a phone that is not in international form (no
 * phone, `null`, passes: each adapter knows which methods need one). Every
 * adapter calls it first in `createCharge`.
 */
export function assertChargeInput(provider: PaymentProviderId, input: ChargeInput): void {
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new PaymentRejectedError(
      provider,
      "invalid_amount",
      "The amount must be a positive whole number of minor units",
    );
  }
  if (input.currency !== "ETB") {
    throw new PaymentRejectedError(
      provider,
      "invalid_amount",
      `Currency ${input.currency} is not supported`,
    );
  }
  if (input.reference.trim() === "") {
    throw new PaymentRejectedError(provider, "invalid_input", "The charge needs a reference");
  }
  if (input.method.trim() === "") {
    throw new PaymentRejectedError(provider, "unsupported_method", "The charge needs a method");
  }
  if (input.phone !== null && !INTERNATIONAL_PHONE.test(input.phone)) {
    throw new PaymentRejectedError(
      provider,
      "invalid_input",
      "The phone must be in international form, such as +251911234567",
    );
  }
}
