/**
 * "Share evenly" (EPIC-02/D9): gives each waiter one block of neighbouring
 * tables, in the order given. Block sizes differ by at most one, and the
 * first waiters get the extra table: seven tables for two waiters are 4
 * and 3. With no waiters there is nothing to share, and no pairs.
 */
export function shareInBlocks<T, W>(tables: readonly T[], waiters: readonly W[]): [T, W][] {
  if (waiters.length === 0) return [];
  const base = Math.floor(tables.length / waiters.length);
  const extra = tables.length % waiters.length;
  const pairs: [T, W][] = [];
  let next = 0;
  for (const [index, waiter] of waiters.entries()) {
    const size = base + (index < extra ? 1 : 0);
    for (const table of tables.slice(next, next + size)) pairs.push([table, waiter]);
    next += size;
  }
  return pairs;
}
