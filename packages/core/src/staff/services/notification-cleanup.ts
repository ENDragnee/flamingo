import type { Db, Tx } from "@waldo/db";
import { deleteDismissedBefore } from "../repositories/notifications";

/**
 * Deletes notifications dismissed before `before`, for the daily cleanup
 * job (EPIC-03 design, "Risks"; ARCH-006 §6). Undismissed ones stay however
 * old they are. Returns how many went.
 */
export function deleteDismissedNotifications(db: Db | Tx, before: Date): Promise<number> {
  return deleteDismissedBefore(db, before);
}
