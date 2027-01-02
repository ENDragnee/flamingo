export { applyAdjustment, decideAdjustment, removeAdjustment } from "./services/adjustments";
export { authorizeCharge, cancelCharge, getCharge, startCharge } from "./services/charges";
export {
  chargeView,
  resolveProvider,
  type ChargeCtx,
  type GatewayCtx,
  type Payments,
} from "./services/gateway";
export { getPaymentSettings, updatePaymentSettings } from "./services/payment-settings";
export { listPaidBills } from "./services/paid-bills";
export { getBillPayment } from "./services/payment-view";
export { listPaymentReview, markPaymentReviewed } from "./services/review";
export {
  refreshCharge,
  settleCharge,
  type Settlement,
  type SettleOutcome,
} from "./services/settle";
export { sweepCharges } from "./services/sweep";
export { receiveWebhook, type WebhookReceipt } from "./services/webhook";
export { payPart, recordPayment, type PaidPart, type PartPayment } from "./services/payments";
export { splitBill } from "./services/splits";
export { voidBill } from "./services/void";

export { recordFolioPayment, startFolioCharge } from "./services/folio-payments";

export {
  chargeToRoom,
  type RoomChargeCtx,
  type RoomChargeLimiter,
  type RoomChargeVerdict,
} from "./services/room-charge";

/** For the demo seed, which notifies whoever may approve a discount. */
export { holdersOf } from "./repositories/users";
export { lockBill, type LockedBill } from "./repositories/bills";
export { needsApproval } from "./domain/approval";
export { PAYMENT_LOCK_TEXT, paymentLock, type PaymentLockReason } from "./domain/lock";
export {
  splitByItem,
  splitEvenly,
  type Assignment,
  type ByItemSplit,
  type Misassigned,
  type SplitLine,
} from "./domain/split";
export {
  billTotals,
  percentOf,
  type BillTotals,
  type TotalAdjustment,
  type TotalLine,
} from "./domain/totals";
export type { CacheInvalidation, CachedData, Ctx, DomainError } from "../context";
