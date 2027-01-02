import type { StaffActor } from "@waldo/capabilities";
import type {
  ApplyAdjustment,
  AuthorizeCharge,
  BillPaymentView,
  ChargeView,
  ClosedDayList,
  ClosedDayListQuery,
  ClosedDayView,
  CloseDay,
  DayClosePreview,
  PaidBillList,
  PaidBillListQuery,
  PaymentReviewEntry,
  PaymentSettingsView,
  RecordPayment,
  SplitBill,
  StartCharge,
  UpdatePaymentSettings,
  VoidBill,
} from "@waldo/contracts";
import type { Result } from "@waldo/shared";
import type { UseCaseError } from "../../deps";

/**
 * Bill payment (EPIC-04). Each call checks its permission and the row rule
 * (the bill's owner, or `billing.payment.take-any`) itself; `headers` are
 * the request's, for the audit entry.
 */
export interface BillingModuleDeps {
  /** FEATURE-0402: the bill's payment view; an unlocked bill gets its whole part. */
  getBillPayment(actor: StaffActor, billId: string): Promise<Result<BillPaymentView, UseCaseError>>;
  /** FEATURE-0402 (`billing.payment.take-any`): every day's paid bills, last paid first. */
  listPaidBills(
    actor: StaffActor,
    query: PaidBillListQuery,
  ): Promise<Result<PaidBillList, UseCaseError>>;
  /** FEATURE-0402: cash, card with its POS reference, or a manual entry, on one part. */
  recordPayment(
    actor: StaffActor,
    partId: string,
    input: RecordPayment,
    headers: Headers,
  ): Promise<Result<BillPaymentView, UseCaseError>>;
  /** FEATURE-0403: whole, even or by item, while no part is paid and no charge waits. */
  splitBill(
    actor: StaffActor,
    billId: string,
    input: SplitBill,
    headers: Headers,
  ): Promise<Result<BillPaymentView, UseCaseError>>;
  /** FEATURE-0404: a discount or comp; above the limit it waits for admin. */
  applyAdjustment(
    actor: StaffActor,
    billId: string,
    input: ApplyAdjustment,
    headers: Headers,
  ): Promise<Result<BillPaymentView, UseCaseError>>;
  /** FEATURE-0404: admin approves or declines a waiting adjustment. */
  decideAdjustment(
    actor: StaffActor,
    id: string,
    decision: "approve" | "decline",
    headers: Headers,
  ): Promise<Result<BillPaymentView, UseCaseError>>;
  /** FEATURE-0404: remove an applied adjustment, or withdraw a waiting one. */
  removeAdjustment(
    actor: StaffActor,
    id: string,
    headers: Headers,
  ): Promise<Result<BillPaymentView, UseCaseError>>;
  /** FEATURE-0405: admin voids an open bill with no payments, with a reason. */
  voidBill(
    actor: StaffActor,
    billId: string,
    input: VoidBill,
    headers: Headers,
  ): Promise<Result<BillPaymentView, UseCaseError>>;
  /** FEATURE-0406 (`settings.day.close`): what closing the open day would record. */
  dayClosePreview(actor: StaffActor): Promise<Result<DayClosePreview, UseCaseError>>;
  /** FEATURE-0406: close the open day with the cash count. */
  closeDay(
    actor: StaffActor,
    input: CloseDay,
    headers: Headers,
  ): Promise<Result<ClosedDayView, UseCaseError>>;
  /** FEATURE-0406: the closed days, newest first. */
  listClosedDays(
    actor: StaffActor,
    query: ClosedDayListQuery,
  ): Promise<Result<ClosedDayList, UseCaseError>>;
  /** FEATURE-0406: a closed day's record, read-only. */
  getClosedDay(actor: StaffActor, id: string): Promise<Result<ClosedDayView, UseCaseError>>;
  /** FEATURE-0410: start a push charge on one due part; the provider is asked after the commit. */
  startCharge(
    actor: StaffActor,
    partId: string,
    input: StartCharge,
    headers: Headers,
  ): Promise<Result<ChargeView, UseCaseError>>;
  /** FEATURE-0410: the charge, verified with its provider when last checked over 3 s ago. */
  getCharge(actor: StaffActor, id: string): Promise<Result<ChargeView, UseCaseError>>;
  /** FEATURE-0410: the one-time code the guest received. */
  authorizeCharge(
    actor: StaffActor,
    id: string,
    input: AuthorizeCharge,
    headers: Headers,
  ): Promise<Result<ChargeView, UseCaseError>>;
  /** FEATURE-0410: cancel a waiting charge; the part takes another method at once. */
  cancelCharge(
    actor: StaffActor,
    id: string,
    headers: Headers,
  ): Promise<Result<ChargeView, UseCaseError>>;
  /** FEATURE-0410 (`settings.payments.manage`): the discount limit and the provider per method. */
  getPaymentSettings(actor: StaffActor): Promise<Result<PaymentSettingsView, UseCaseError>>;
  updatePaymentSettings(
    actor: StaffActor,
    input: UpdatePaymentSettings,
    headers: Headers,
  ): Promise<Result<PaymentSettingsView, UseCaseError>>;
  /** FEATURE-0410 (`billing.payment.review`): manual payments and overpayments not yet reviewed. */
  listPaymentReview(actor: StaffActor): Promise<Result<PaymentReviewEntry[], UseCaseError>>;
  markPaymentReviewed(
    actor: StaffActor,
    id: string,
    headers: Headers,
  ): Promise<Result<PaymentReviewEntry, UseCaseError>>;
}
