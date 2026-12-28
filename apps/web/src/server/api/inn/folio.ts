import type { InnFolioDeps } from "@waldo/api";
import { recordFolioPayment, startFolioCharge } from "@waldo/core/billing";
import { getFolio, reverseFolioLine } from "@waldo/core/inn";
import { chargeContextFor, contextFor } from "@/server/context";

/**
 * The folio, its payments, charges and corrections (FEATURE-0605; EPIC-06/D16
 * to D18). The view and reversals are `@waldo/core/inn`'s; payments and
 * charges are `@waldo/core/billing`'s, with the charge context, as they
 * reach a payment provider or its settings (D17).
 */
export const folio: InnFolioDeps = {
  getFolio: (actor, bookingId) => getFolio(contextFor(actor), bookingId),
  recordPayment: (actor, folioId, input, headers) =>
    recordFolioPayment(chargeContextFor(actor, headers), folioId, input),
  startCharge: (actor, folioId, input, headers) =>
    startFolioCharge(chargeContextFor(actor, headers), folioId, input),
  reverseLine: (actor, folioId, lineId, input, headers) =>
    reverseFolioLine(contextFor(actor, headers), folioId, lineId, input),
};
