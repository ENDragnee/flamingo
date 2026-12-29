export { getBill, moveTab, openTab, openTableBill, type OpenedBill } from "./services/bills";
/** For `lounge` seating a reservation, inside its transaction (EPIC-05/D8). */
export { openBillForSeating } from "./services/bills";
export { approveRound, listApprovals, rejectRound } from "./services/approval";
export {
  addDraftItem,
  editRejectedRound,
  removeDraftItem,
  sendRound,
  updateDraftItem,
} from "./services/rounds";
export { counterServe, markReady, stationQueue, ticketView } from "./services/tickets";
/** Where `stock` joins tickets and rounds, bound by `createCore()` (EPIC-09/D2). */
export { NO_HOOKS, type PreparedTicket, type ServiceHooks } from "./services/hooks";
/** For `billing`'s use cases, inside their transaction (ARCH-003). */
export { closeRoundIfServed } from "./repositories/tickets";
export { closeBill, isPaying, stopBillWork, type StoppedWork } from "./services/closing";
/** For `lounge`'s "Left without ordering", inside its transaction (EPIC-05/D9). */
export { closeEmptyBill, LEFT_WITHOUT_ORDERING } from "./services/empty-bill";
export { markServed, openTabs, tableBoard } from "./services/floor";
export { attendCall, callWaiter, listOpenCalls, ON_THE_WAY, type GuestCtx } from "./services/calls";
export { boardStatus, type BoardStatus } from "./domain/board";
export { checkDraft, type DraftLine, type SendCheck } from "./domain/send-check";
export { REJECT_REASON_TEXT, splitByStation, ticketLabel, type Station } from "./domain/tickets";
export { billLabel, canUseTable, isOwner } from "./domain/rules";
export type { CacheInvalidation, CachedData, Ctx, DomainError } from "../context";
