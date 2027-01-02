import { Prisma, type Db, type Tx } from "@waldo/db";
import { WAITER_ROLE } from "../domain/waiters";

export interface Waiter {
  id: string;
  name: string;
}

/** Who is an active waiter: the one rule every query here uses. */
const ACTIVE_WAITER = Prisma.sql`"role" = ${WAITER_ROLE} AND NOT "banned"`;

/**
 * The account if it is an active waiter. Its row stays share-locked until
 * the transaction ends, so a deactivation or role change made meanwhile
 * waits, and then sees (and unassigns) what this transaction wrote.
 */
export async function lockActiveWaiter(tx: Tx, id: string): Promise<Waiter | null> {
  const rows = await tx.$queryRaw<Waiter[]>`
    SELECT "id", "name" FROM "User"
    WHERE "id" = ${id}::uuid AND ${ACTIVE_WAITER}
    FOR SHARE`;
  return rows[0] ?? null;
}

/** Every active waiter by name, for a list to choose from. Locks nothing. */
export function activeWaiters(db: Db | Tx): Promise<Waiter[]> {
  return db.$queryRaw<Waiter[]>`
    SELECT "id", "name" FROM "User"
    WHERE ${ACTIVE_WAITER}
    ORDER BY "name", "id"`;
}

/** Every active waiter by name, share-locked like `lockActiveWaiter`. */
export function lockActiveWaiters(tx: Tx): Promise<Waiter[]> {
  return tx.$queryRaw<Waiter[]>`
    SELECT "id", "name" FROM "User"
    WHERE ${ACTIVE_WAITER}
    ORDER BY "name", "id"
    FOR SHARE`;
}
