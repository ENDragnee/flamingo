import type { StaffActor } from "@waldo/capabilities";
import type {
  BillView,
  BusinessDayView,
  CurrentDay,
  MoveTab,
  OpenBill,
  OpenDay,
  OpenTab,
} from "@waldo/contracts";
import type { Result } from "@waldo/shared";
import type { UseCaseError } from "./deps";

/**
 * Table service (EPIC-03). Each call checks its permission and the row rules
 * (the bill's owner, the table's waiter) itself; `headers` are the
 * request's, for the audit entry.
 */
export interface ServiceDeps {
  /** The open business day or `null` (EPIC-03/D2). */
  currentDay(actor: StaffActor): Promise<CurrentDay>;
  /** `settings.day.open`: the cashier opens the day with the float. */
  openDay(
    actor: StaffActor,
    input: OpenDay,
    headers: Headers,
  ): Promise<Result<BusinessDayView, UseCaseError>>;
  /** Opens the table's bill, or gives the one already open (`created: false`). */
  openBill(
    actor: StaffActor,
    input: OpenBill,
    headers: Headers,
  ): Promise<Result<{ bill: BillView; created: boolean }, UseCaseError>>;
  openTab(
    actor: StaffActor,
    input: OpenTab,
    headers: Headers,
  ): Promise<Result<BillView, UseCaseError>>;
  moveTab(
    actor: StaffActor,
    id: string,
    input: MoveTab,
    headers: Headers,
  ): Promise<Result<BillView, UseCaseError>>;
  getBill(actor: StaffActor, id: string): Promise<Result<BillView, UseCaseError>>;
}
