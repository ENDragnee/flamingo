import type { StaffActor } from "@waldo/capabilities";
import type {
  AddDraftItem,
  ApprovalQueueEntry,
  BillView,
  BusinessDayView,
  CurrentDay,
  MoveTab,
  OpenBill,
  OpenDay,
  OpenTab,
  OpenTabSummary,
  RejectRound,
  RoundView,
  StationQueue,
  TableBoard,
  TicketView,
  UpdateDraftItem,
} from "@waldo/contracts";
import type { Result } from "@waldo/shared";
import type { UseCaseError } from "../../deps";

/**
 * Table service (EPIC-03). Each call checks its permission and the row rules
 * (the bill's owner, the table's waiter) itself; `headers` are the
 * request's, for the audit entry.
 */
export interface ServiceModuleDeps {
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

  /** FEATURE-0303: the owner's draft, send, and edit of a rejected round. Each returns the bill. */
  addDraftItem(
    actor: StaffActor,
    billId: string,
    input: AddDraftItem,
    headers: Headers,
  ): Promise<Result<BillView, UseCaseError>>;
  updateDraftItem(
    actor: StaffActor,
    billId: string,
    lineId: string,
    input: UpdateDraftItem,
    headers: Headers,
  ): Promise<Result<BillView, UseCaseError>>;
  removeDraftItem(
    actor: StaffActor,
    billId: string,
    lineId: string,
    headers: Headers,
  ): Promise<Result<BillView, UseCaseError>>;
  sendRound(
    actor: StaffActor,
    id: string,
    headers: Headers,
  ): Promise<Result<BillView, UseCaseError>>;
  editRejectedRound(
    actor: StaffActor,
    id: string,
    headers: Headers,
  ): Promise<Result<BillView, UseCaseError>>;

  /** FEATURE-0304: the cashier's queue, approve and reject (`service.round.approve`). */
  listApprovals(actor: StaffActor): Promise<ApprovalQueueEntry[]>;
  approveRound(
    actor: StaffActor,
    id: string,
    headers: Headers,
  ): Promise<Result<RoundView, UseCaseError>>;
  rejectRound(
    actor: StaffActor,
    id: string,
    input: RejectRound,
    headers: Headers,
  ): Promise<Result<RoundView, UseCaseError>>;

  /** FEATURE-0305: a station's queue, mark ready and counter serve (`service.ticket.advance` in the station's scope). */
  stationQueue(actor: StaffActor, station: "bar" | "kitchen"): Promise<StationQueue>;
  markReady(
    actor: StaffActor,
    id: string,
    headers: Headers,
  ): Promise<Result<TicketView, UseCaseError>>;
  counterServe(
    actor: StaffActor,
    id: string,
    headers: Headers,
  ): Promise<Result<TicketView, UseCaseError>>;

  /** FEATURE-0306: mark served (`service.ticket.serve`, owner only), the table board and open tabs. */
  markServed(
    actor: StaffActor,
    id: string,
    headers: Headers,
  ): Promise<Result<TicketView, UseCaseError>>;
  tableBoard(actor: StaffActor): Promise<TableBoard>;
  openTabs(actor: StaffActor): Promise<OpenTabSummary[]>;
}
