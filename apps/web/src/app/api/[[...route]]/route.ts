import { createApiHandler } from "@waldo/api";
import { hashPassword } from "@waldo/auth/server";
import { createCore } from "@waldo/core";
import {
  applyAdjustment,
  authorizeCharge,
  cancelCharge,
  decideAdjustment,
  getBillPayment,
  getCharge,
  getPaymentSettings,
  listPaymentReview,
  markPaymentReviewed,
  receiveWebhook,
  recordPayment,
  removeAdjustment,
  splitBill,
  startCharge,
  sweepCharges,
  updatePaymentSettings,
  voidBill,
} from "@waldo/core/billing";
import {
  addCategory,
  addItem,
  addServe,
  deleteItem,
  listCategories,
  listItems,
  listOrderable,
  reorderCategories,
  reorderServes,
  retireServe,
  setHidden,
  setSoldOut,
  updateCategory,
  updateItem,
  updateServe,
} from "@waldo/core/menu";
import {
  addDraftItem,
  approveRound,
  attendCall,
  callWaiter,
  counterServe,
  editRejectedRound,
  getBill,
  listApprovals,
  listOpenCalls,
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
import {
  closeDay,
  currentDay,
  dayClosePreview,
  getClosedDay,
  listFeatureFlags,
  openDay,
  updateFeatureFlag,
} from "@waldo/core/settings";
import {
  addStaff,
  createRole,
  deleteRole,
  dismissNotification,
  listNotifications,
  listRoles,
  listStaff,
  reactivateStaff,
  resetStaffPassword,
  updateRole,
} from "@waldo/core/staff";
import {
  addSection,
  assignWaiter,
  createTable,
  listSections,
  listTables,
  removeSection,
  removeTable,
  renameSection,
  reorderSections,
  shareTablesEvenly,
  updateTable,
} from "@waldo/core/venue";
import { after } from "next/server";
import { env } from "@/env";
import { audit } from "@/server/audit";
import { auth, guard } from "@/server/auth";
import { clock } from "@/server/clock";
import { inboxCache } from "@/server/cache";
import { cleanup } from "@/server/cleanup";
import { chargeContextFor, contextFor, gatewayContext, guestContext } from "@/server/context";
import { defaultFor, effectiveFlags } from "@/server/feature-flags";
import { idempotency } from "@/server/idempotency";
import { menuCache } from "@/server/menu-cache";
import { rateLimit } from "@/server/rate-limit";
import { outbox, realtime } from "@/server/realtime";

/**
 * Every `/api/*` request goes to the Hono app in `@waldo/api`
 * (ARCH-004 §3), including `/api/auth/*`, which it passes to Better Auth.
 * It reads the request, so each call is dynamic.
 */
const core = createCore();
const api = createApiHandler({
  clock,
  authHandler: auth.handler,
  guard,
  idempotency,
  featureFlags: {
    effective: (actor) => effectiveFlags({ userId: actor.id, roles: [actor.role] }),
    list: async (actor) => listFeatureFlags(contextFor(actor), defaultFor),
    update: (actor, key, input, headers) =>
      updateFeatureFlag(contextFor(actor, headers), defaultFor, key, input),
  },
  menu: {
    listOrderable: (actor) => listOrderable(contextFor(actor), menuCache),
    listCategories: (actor) => listCategories(contextFor(actor)),
    createCategory: (actor, input, headers) => addCategory(contextFor(actor, headers), input),
    updateCategory: (actor, id, input, headers) =>
      updateCategory(contextFor(actor, headers), id, input),
    reorderCategories: (actor, input, headers) =>
      reorderCategories(contextFor(actor, headers), input),
    listItems: (actor) => listItems(contextFor(actor)),
    createItem: (actor, input, headers) => addItem(contextFor(actor, headers), input),
    updateItem: (actor, id, input, headers) => updateItem(contextFor(actor, headers), id, input),
    addServe: (actor, itemId, input, headers) =>
      addServe(contextFor(actor, headers), itemId, input),
    updateServe: (actor, itemId, serveId, input, headers) =>
      updateServe(contextFor(actor, headers), itemId, serveId, input),
    reorderServes: (actor, itemId, input, headers) =>
      reorderServes(contextFor(actor, headers), itemId, input),
    retireServe: (actor, itemId, serveId, headers) =>
      retireServe(contextFor(actor, headers), itemId, serveId),
    setSoldOut: (actor, id, input, headers) => setSoldOut(contextFor(actor, headers), id, input),
    setHidden: (actor, id, input, headers) => setHidden(contextFor(actor, headers), id, input),
    deleteItem: (actor, id, headers) => deleteItem(contextFor(actor, headers), id),
  },
  realtime: { tokens: realtime.tokens, ...(realtime.stream ? { stream: realtime.stream } : {}) },
  roles: {
    list: (actor) => listRoles(contextFor(actor)),
    create: (actor, input, headers) => createRole(contextFor(actor, headers), input),
    update: (actor, key, input, headers) => updateRole(contextFor(actor, headers), key, input),
    remove: (actor, key, headers) => deleteRole(contextFor(actor, headers), key),
  },
  staff: {
    list: (actor) => listStaff(contextFor(actor)),
    create: (actor, input, headers) => addStaff(contextFor(actor, headers), hashPassword, input),
    update: (actor, id, input, headers) => core.staff.update(contextFor(actor, headers), id, input),
    deactivate: (actor, id, headers) => core.staff.deactivate(contextFor(actor, headers), id),
    reactivate: (actor, id, headers) => reactivateStaff(contextFor(actor, headers), id),
    resetPassword: (actor, id, input, headers) =>
      resetStaffPassword(contextFor(actor, headers), hashPassword, id, input),
  },
  service: {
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
  },
  billing: {
    getBillPayment: (actor, billId) => getBillPayment(contextFor(actor), billId),
    recordPayment: (actor, partId, input, headers) =>
      recordPayment(chargeContextFor(actor, headers), partId, input),
    splitBill: (actor, billId, input, headers) =>
      splitBill(contextFor(actor, headers), billId, input),
    applyAdjustment: (actor, billId, input, headers) =>
      applyAdjustment(contextFor(actor, headers), billId, input),
    decideAdjustment: (actor, id, decision, headers) =>
      decideAdjustment(contextFor(actor, headers), id, decision),
    removeAdjustment: (actor, id, headers) => removeAdjustment(contextFor(actor, headers), id),
    voidBill: (actor, billId, input, headers) =>
      voidBill(contextFor(actor, headers), billId, input),
    dayClosePreview: (actor) => dayClosePreview(contextFor(actor)),
    closeDay: (actor, input, headers) => closeDay(contextFor(actor, headers), input),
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
    markPaymentReviewed: (actor, id, headers) =>
      markPaymentReviewed(contextFor(actor, headers), id),
  },
  // Provider webhooks, signed (FEATURE-0410).
  webhooks: {
    payments: async (provider, raw) => {
      const result = await receiveWebhook(gatewayContext(), provider, raw);
      return result.ok ? { ok: true, value: { ...result.value } } : result;
    },
  },
  venue: {
    listSections: (actor) => listSections(contextFor(actor)),
    addSection: (actor, input, headers) => addSection(contextFor(actor, headers), input),
    renameSection: (actor, id, input, headers) =>
      renameSection(contextFor(actor, headers), id, input),
    reorderSections: (actor, input, headers) => reorderSections(contextFor(actor, headers), input),
    removeSection: (actor, id, headers) => removeSection(contextFor(actor, headers), id),
    listTables: (actor) => listTables(contextFor(actor)),
    createTable: (actor, input, headers) => createTable(contextFor(actor, headers), input),
    updateTable: (actor, id, input, headers) => updateTable(contextFor(actor, headers), id, input),
    removeTable: (actor, id, headers) => removeTable(contextFor(actor, headers), id),
    assignWaiter: (actor, id, input, headers) =>
      assignWaiter(contextFor(actor, headers), id, input),
    shareEvenly: (actor, headers) => shareTablesEvenly(contextFor(actor, headers)),
  },
  // calls (FEATURE-0307)
  notifications: {
    // Read through each person's cached inbox (`inboxCache`, ARCH-006 §4).
    list: (actor) => inboxCache.read(actor.id, () => listNotifications(contextFor(actor))),
    dismiss: (actor, id, headers) => dismissNotification(contextFor(actor, headers), id),
  },
  calls: {
    list: (actor) => listOpenCalls(contextFor(actor)),
    attend: (actor, id, headers) => attendCall(contextFor(actor, headers), id),
    guestCall: (qrCode) => callWaiter(guestContext(), qrCode),
  },
  rateLimit,
  // The scheduler's jobs (task 9.2).
  cron: {
    secret: env.CRON_SECRET,
    jobs: {
      cleanup,
      outbox: outbox.job,
      // Every minute (FEATURE-0410, EPIC-04/D8).
      "charges-sweep": () => sweepCharges(gatewayContext()),
    },
  },
});

/**
 * Buffered audit entries (failed sign-ins, refusals) are written once the
 * response is sent. On a serverless host the process may stop soon after,
 * so the flush timer alone is not enough.
 */
async function handler(request: Request): Promise<Response> {
  const response = await api(request);
  if (audit.pendingCount() > 0) after(() => audit.flush());
  return response;
}

export {
  handler as DELETE,
  handler as GET,
  handler as HEAD,
  handler as PATCH,
  handler as POST,
  handler as PUT,
};
