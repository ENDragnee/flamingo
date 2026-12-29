import type { ServiceModuleDeps } from "@waldo/api";
import {
  approveRound,
  editRejectedRound,
  getBill,
  listApprovals,
  markServed,
  moveTab,
  openTab,
  openTableBill,
  openTabs,
  rejectRound,
  removeDraftItem,
  stationQueue,
  tableBoard,
  updateDraftItem,
} from "@waldo/core/service";
import { currentDay, openDay } from "@waldo/core/settings";
import { contextFor } from "@/server/context";
import { core } from "@/server/core";

/**
 * The service module's use cases for `@waldo/api` (EPIC-11/D5). Adding to a
 * draft, sending, marking ready and serving at the counter run stock's
 * hooks, so they go through `core` (EPIC-09/D2).
 */
export const service: ServiceModuleDeps = {
  currentDay: (actor) => currentDay(contextFor(actor)),
  openDay: (actor, input, headers) => openDay(contextFor(actor, headers), input),
  openBill: (actor, input, headers) => openTableBill(contextFor(actor, headers), input),
  openTab: (actor, input, headers) => openTab(contextFor(actor, headers), input),
  moveTab: (actor, id, input, headers) => moveTab(contextFor(actor, headers), id, input),
  getBill: (actor, id) => getBill(contextFor(actor), id),
  addDraftItem: (actor, billId, input, headers) =>
    core.service.addDraftItem(contextFor(actor, headers), billId, input),
  updateDraftItem: (actor, billId, lineId, input, headers) =>
    updateDraftItem(contextFor(actor, headers), billId, lineId, input),
  removeDraftItem: (actor, billId, lineId, headers) =>
    removeDraftItem(contextFor(actor, headers), billId, lineId),
  sendRound: (actor, id, headers) => core.service.sendRound(contextFor(actor, headers), id),
  editRejectedRound: (actor, id, headers) => editRejectedRound(contextFor(actor, headers), id),
  listApprovals: (actor) => listApprovals(contextFor(actor)),
  approveRound: (actor, id, headers) => approveRound(contextFor(actor, headers), id),
  rejectRound: (actor, id, input, headers) => rejectRound(contextFor(actor, headers), id, input),
  stationQueue: (actor, station) => stationQueue(contextFor(actor), station),
  markReady: (actor, id, headers) => core.service.markReady(contextFor(actor, headers), id),
  counterServe: (actor, id, headers) => core.service.counterServe(contextFor(actor, headers), id),
  markServed: (actor, id, headers) => markServed(contextFor(actor, headers), id),
  tableBoard: (actor) => tableBoard(contextFor(actor)),
  openTabs: (actor) => openTabs(contextFor(actor)),
};
