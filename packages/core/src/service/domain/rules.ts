/**
 * The row rules of table service (EPIC-03/D1), on top of permissions. Pure
 * functions: the use cases pass in what they read.
 */

/**
 * A waiter opens a bill only on a table assigned to them or unassigned. A
 * bartender, who is never a table's waiter, may therefore use only
 * unassigned tables when moving a tab.
 */
export function canUseTable(actorId: string, table: { waiterId: string | null }): boolean {
  return table.waiterId === null || table.waiterId === actorId;
}

/**
 * Only the bill's owner changes drafts, sends rounds, edits rejected rounds,
 * marks served and moves a tab. Admin is not exempt (D1).
 */
export function isOwner(actorId: string, bill: { ownerId: string }): boolean {
  return bill.ownerId === actorId;
}

/** How a bill is named on every screen: its table's label, or the tab's guest name. */
export function billLabel(bill: {
  table: { label: string } | null;
  tabName: string | null;
}): string {
  return bill.table?.label ?? bill.tabName ?? "";
}
