import type { AddDraftItem, UpdateStaff } from "@waldo/contracts";
import type { Ctx } from "./context";
import { addDraftItem, counterServe, markReady, sendRound, type ServiceHooks } from "./service";
import { createStaffListeners, deactivateStaff, onWaiterRoleLost, updateStaff } from "./staff";
import { servingsLeftHook, useForTicket, type StockTracking } from "./stock";
import { unassignWaiter } from "./venue";

export interface CoreOptions {
  /**
   * Whether the venue tracks stock (EPIC-09/D10): the `stock` flag with no
   * subject. The app passes `() => venueFlag("stock")`. Without it, nothing
   * is tracked.
   */
  stockTracking?: StockTracking;
}

const NOT_TRACKED: StockTracking = () => Promise.resolve(false);

/**
 * Stock's service hooks (EPIC-09/D2), each wired once its lane has built it
 * (FEATURE-0904 replaces `useForTicket` and `servingsLeftHook`). A hook that
 * is still `undefined` is left out, so service works as it always has.
 */
function stockHooks(stockTracking: StockTracking): ServiceHooks {
  const ticketUse = useForTicket;
  const servings = servingsLeftHook;
  return {
    ...(ticketUse && {
      ticketPrepared: (ctx, tx, ticket) => ticketUse({ ...ctx, stockTracking }, tx, ticket),
    }),
    ...(servings && {
      servingsLeft: (tx, serveIds) => servings(tx, serveIds, stockTracking),
    }),
  };
}

/**
 * Wires the modules' listeners and hooks once, at start-up (EPIC-02/D10,
 * EPIC-09/D2), so `staff` never imports the modules that react to it and
 * `service` never imports `stock`. Use cases that run listeners or hooks
 * are reached through here; the rest are imported directly.
 */
export function createCore({ stockTracking = NOT_TRACKED }: CoreOptions = {}) {
  const staffListeners = createStaffListeners();
  onWaiterRoleLost(staffListeners, unassignWaiter);
  const hooks = stockHooks(stockTracking);

  return {
    staff: {
      update: (ctx: Ctx, id: string, input: UpdateStaff) =>
        updateStaff(ctx, staffListeners, id, input),
      deactivate: (ctx: Ctx, id: string) => deactivateStaff(ctx, staffListeners, id),
    },
    /** The ticket and round use cases stock joins (EPIC-09/D2, D4). */
    service: {
      markReady: (ctx: Ctx, id: string) => markReady(ctx, hooks, id),
      counterServe: (ctx: Ctx, id: string) => counterServe(ctx, hooks, id),
      addDraftItem: (ctx: Ctx, billId: string, input: AddDraftItem) =>
        addDraftItem(ctx, hooks, billId, input),
      sendRound: (ctx: Ctx, id: string) => sendRound(ctx, hooks, id),
    },
  };
}

export type Core = ReturnType<typeof createCore>;
