import type { Db, Tx } from "@waldo/db";

/**
 * Deletes notifications dismissed before `before`, for the daily cleanup
 * job (EPIC-03 design, "Risks"; ARCH-006 §6). Undismissed ones stay however
 * old they are. Returns how many went.
 */
export async function deleteDismissedNotifications(db: Db | Tx, before: Date): Promise<number> {
  const { count } = await db.notification.deleteMany({ where: { dismissedAt: { lt: before } } });
  return count;
}
