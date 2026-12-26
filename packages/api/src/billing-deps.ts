import type { StaffActor } from "@waldo/capabilities";
import type {
  ApplyAdjustment,
  BillPaymentView,
  ClosedDayView,
  CloseDay,
  DayClosePreview,
  RecordPayment,
  SplitBill,
  VoidBill,
} from "@waldo/contracts";
import type { Result } from "@waldo/shared";
import type { UseCaseError } from "./deps";

/**
 * Bill payment (EPIC-04). Each call checks its permission and the row rule
 * (the bill's owner, or `billing.payment.take-any`) itself; `headers` are
 * the request's, for the audit entry.
 */
export interface BillingDeps {
  /** FEATURE-0402: the bill's payment view; an unlocked bill gets its whole part. */
  getBillPayment(actor: StaffActor, billId: string): Promise<Result<BillPaymentView, UseCaseError>>;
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
  /** FEATURE-0406: a closed day's record, read-only. */
  getClosedDay(actor: StaffActor, id: string): Promise<Result<ClosedDayView, UseCaseError>>;
}
