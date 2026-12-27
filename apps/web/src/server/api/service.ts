import type { ServiceModuleDeps } from "@waldo/api";
import {
  addDraftItem,
  approveRound,
  counterServe,
  editRejectedRound,
  getBill,
  listApprovals,
  markReady,
  markServed,
  moveTab,
  openTab,
  openTableBill,
  openTabs,
  rejectRound,
  removeDraftItem,
  sendRound,
  stationQueue,
  tableBoard,
  updateDraftItem,
} from "@waldo/core/service";
import { currentDay, openDay } from "@waldo/core/settings";
import { contextFor } from "@/server/context";

/**
 * The service module's use cases for `@waldo/api` (EPIC-11/D5). Its wiring is
 * moved here as it was; FEATURE-1104 moves the module itself.
 */
export const service: ServiceModuleDeps = {
  currentDay: (actor) => currentDay(contextFor(actor)),
  openDay: (actor, input, headers) => openDay(contextFor(actor, headers), input),
  openBill: (actor, input, headers) => openTableBill(contextFor(actor, headers), input),
  openTab: (actor, input, headers) => openTab(contextFor(actor, headers), input),
  moveTab: (actor, id, input, headers) => moveTab(contextFor(actor, headers), id, input),
  getBill: (actor, id) => getBill(contextFor(actor), id),
  addDraftItem: (actor, billId, input, headers) =>
    addDraftItem(contextFor(actor, headers), billId, input),
  updateDraftItem: (actor, billId, lineId, input, headers) =>
    updateDraftItem(contextFor(actor, headers), billId, lineId, input),
  removeDraftItem: (actor, billId, lineId, headers) =>
    removeDraftItem(contextFor(actor, headers), billId, lineId),
  sendRound: (actor, id, headers) => sendRound(contextFor(actor, headers), id),
  editRejectedRound: (actor, id, headers) => editRejectedRound(contextFor(actor, headers), id),
  listApprovals: (actor) => listApprovals(contextFor(actor)),
  approveRound: (actor, id, headers) => approveRound(contextFor(actor, headers), id),
  rejectRound: (actor, id, input, headers) => rejectRound(contextFor(actor, headers), id, input),
  stationQueue: (actor, station) => stationQueue(contextFor(actor), station),
  markReady: (actor, id, headers) => markReady(contextFor(actor, headers), id),
  counterServe: (actor, id, headers) => counterServe(contextFor(actor, headers), id),
  markServed: (actor, id, headers) => markServed(contextFor(actor, headers), id),
  tableBoard: (actor) => tableBoard(contextFor(actor)),
  openTabs: (actor) => openTabs(contextFor(actor)),
};
