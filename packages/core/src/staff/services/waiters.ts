import type { Tx } from "@waldo/db";
import type { Ctx } from "../../context";
import type { Waiter } from "../repositories/waiters";

/**
 * Runs inside the staff change's transaction when an account stops being an
 * active waiter: deactivated, or given another role (EPIC-02/D10). It writes
 * through `tx`, so its changes commit or roll back with the staff change.
 * It may return what to do once that transaction has committed, such as
 * sending a signal.
 */
export type WaiterRoleLostListener = (
  ctx: Ctx,
  tx: Tx,
  waiter: Waiter,
) => Promise<(() => void) | void>;

/**
 * Who hears about staff changes. Other modules register here through
 * `createCore()`, so `staff` never imports them.
 */
export interface StaffListeners {
  waiterRoleLost: WaiterRoleLostListener[];
}

export function createStaffListeners(): StaffListeners {
  return { waiterRoleLost: [] };
}

export function onWaiterRoleLost(listeners: StaffListeners, listener: WaiterRoleLostListener) {
  listeners.waiterRoleLost.push(listener);
}

/** Runs every listener in order; returns their after-commit steps. */
export async function waiterRoleLost(
  listeners: StaffListeners,
  ctx: Ctx,
  tx: Tx,
  waiter: Waiter,
): Promise<(() => void)[]> {
  const afterCommit: (() => void)[] = [];
  for (const listener of listeners.waiterRoleLost) {
    const step = await listener(ctx, tx, waiter);
    if (step) afterCommit.push(step);
  }
  return afterCommit;
}
