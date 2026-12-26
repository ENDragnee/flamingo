import type { Tx } from "@waldo/db";
import type { Ctx } from "../../context";

/** The role that may be given tables (EPIC-02/D9). */
export const WAITER_ROLE = "waiter";

export interface Waiter {
  id: string;
  name: string;
}

/**
 * The account if it is an active waiter. Its row stays share-locked until
 * the transaction ends, so a deactivation or role change made meanwhile
 * waits, and then sees (and unassigns) what this transaction wrote.
 */
export async function lockActiveWaiter(tx: Tx, id: string): Promise<Waiter | null> {
  const rows = await tx.$queryRaw<Waiter[]>`
    SELECT "id", "name" FROM "User"
    WHERE "id" = ${id}::uuid AND "role" = ${WAITER_ROLE} AND NOT "banned"
    FOR SHARE`;
  return rows[0] ?? null;
}

/** Every active waiter by name, share-locked like `lockActiveWaiter`. */
export function lockActiveWaiters(tx: Tx): Promise<Waiter[]> {
  return tx.$queryRaw<Waiter[]>`
    SELECT "id", "name" FROM "User"
    WHERE "role" = ${WAITER_ROLE} AND NOT "banned"
    ORDER BY "name", "id"
    FOR SHARE`;
}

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
