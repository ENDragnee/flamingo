import type { Tx } from "@waldo/db";

/** What the `stock-sync` job reads and locks (FEATURE-0907; EPIC-09/D19). */

/**
 * The job's advisory lock for this transaction; `false` when another run
 * has it, so an overlapping run does nothing.
 */
export async function tryLockStockSync(tx: Tx): Promise<boolean> {
  const [lock] = await tx.$queryRaw<{ locked: boolean }[]>`
    SELECT pg_try_advisory_xact_lock(hashtext('flamingo:cron:stock-sync')) AS locked`;
  return lock?.locked ?? false;
}

/**
 * The menu items sold out for stock (`out_of_stock`), in `id` order: every
 * one, or those among `ids`. A `manual` reason is never listed.
 */
export async function outOfStockItems(tx: Tx, ids?: readonly string[]): Promise<string[]> {
  if (ids?.length === 0) return [];
  const rows = await tx.menuItem.findMany({
    where: { soldOutReason: "out_of_stock", ...(ids && { id: { in: [...ids] } }) },
    select: { id: true },
    orderBy: { id: "asc" },
  });
  return rows.map((row) => row.id);
}
