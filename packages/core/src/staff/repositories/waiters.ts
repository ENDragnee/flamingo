import type { Tx } from "@waldo/db";
import { WAITER_ROLE } from "../domain/waiters";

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
