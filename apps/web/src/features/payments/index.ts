/**
 * Taking payment (EPIC-04/D4, D15): the payment sheet on a bill, voiding one,
 * and the open bills the cashier takes payment on. Routes import the slice from here; its
 * components, hooks and view models stay internal (ARCH-007 §1).
 */
export { OpenBillsSection } from "./components/open-bills-section";
export { TakePayment } from "./components/take-payment.client";
export { VoidBill } from "./components/void-bill.client";
