import type { BillingModuleDeps } from "@waldo/api";
import {
  applyAdjustment,
  authorizeCharge,
  cancelCharge,
  decideAdjustment,
  getBillPayment,
  getCharge,
  getPaymentSettings,
  listPaidBills,
  listPaymentReview,
  markPaymentReviewed,
  recordPayment,
  removeAdjustment,
  splitBill,
  startCharge,
  updatePaymentSettings,
  voidBill,
} from "@waldo/core/billing";
import { closeDay, dayClosePreview, getClosedDay, listClosedDays } from "@waldo/core/settings";
import { chargeContextFor, contextFor } from "@/server/context";

/**
 * The billing module's use cases for `@waldo/api` (EPIC-11/D5): core's
 * `billing`, and the day close from core's `settings`, whose routes are in the
 * billing API module (D4). The staff use cases that reach a payment provider
 * get the charge context.
 */
export const billing: BillingModuleDeps = {
  getBillPayment: (actor, billId) => getBillPayment(contextFor(actor), billId),
  listPaidBills: (actor, query) => listPaidBills(contextFor(actor), query),
  recordPayment: (actor, partId, input, headers) =>
    recordPayment(chargeContextFor(actor, headers), partId, input),
  splitBill: (actor, billId, input, headers) =>
    splitBill(contextFor(actor, headers), billId, input),
  applyAdjustment: (actor, billId, input, headers) =>
    applyAdjustment(contextFor(actor, headers), billId, input),
  decideAdjustment: (actor, id, decision, headers) =>
    decideAdjustment(contextFor(actor, headers), id, decision),
  removeAdjustment: (actor, id, headers) => removeAdjustment(contextFor(actor, headers), id),
  voidBill: (actor, billId, input, headers) => voidBill(contextFor(actor, headers), billId, input),
  dayClosePreview: (actor) => dayClosePreview(contextFor(actor)),
  closeDay: (actor, input, headers) => closeDay(contextFor(actor, headers), input),
  listClosedDays: (actor, query) => listClosedDays(contextFor(actor), query),
  getClosedDay: (actor, id) => getClosedDay(contextFor(actor), id),
  startCharge: (actor, partId, input, headers) =>
    startCharge(chargeContextFor(actor, headers), partId, input),
  getCharge: (actor, id) => getCharge(chargeContextFor(actor), id),
  authorizeCharge: (actor, id, input, headers) =>
    authorizeCharge(chargeContextFor(actor, headers), id, input),
  cancelCharge: (actor, id, headers) => cancelCharge(chargeContextFor(actor, headers), id),
  getPaymentSettings: (actor) => getPaymentSettings(chargeContextFor(actor)),
  updatePaymentSettings: (actor, input, headers) =>
    updatePaymentSettings(chargeContextFor(actor, headers), input),
  listPaymentReview: (actor) => listPaymentReview(contextFor(actor)),
  markPaymentReviewed: (actor, id, headers) => markPaymentReviewed(contextFor(actor, headers), id),
};
