import { deleteDismissedNotifications } from "@waldo/core/staff";
import { withTx } from "@waldo/db";
import { clock } from "./clock";
import { db } from "./db";

/** Dismissed notifications are kept this long, then deleted (EPIC-03 design, "Risks"). */
const DISMISSED_KEPT_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * The daily `cleanup` job (ARCH-006 §6), run by `/api/cron/cleanup`. It
 * holds a Postgres advisory lock for its transaction, so a second run that
 * overlaps does nothing (`ran: false`). Running it again later is safe:
 * each step deletes only what is past its time.
 */
export async function cleanup(): Promise<Record<string, unknown>> {
  const now = clock.now();
  return withTx(db, async (tx) => {
    const [lock] = await tx.$queryRaw<{ locked: boolean }[]>`
      SELECT pg_try_advisory_xact_lock(hashtext('flamingo:cron:cleanup')) AS locked`;
    if (!lock?.locked) return { ran: false };
    const notifications = await deleteDismissedNotifications(
      tx,
      new Date(now.getTime() - DISMISSED_KEPT_MS),
    );
    // Idempotency answers past their 24 hours (DEC-0036); the same delete as
    // the store's `deleteExpired`, inside this job's lock. With Redis on, the
    // table holds only requests Redis could not answer; Redis keys expire by
    // themselves.
    const { count: idempotencyKeys } = await tx.idempotencyKey.deleteMany({
      where: { expiresAt: { lte: now } },
    });
    return { ran: true, notifications, idempotencyKeys };
  });
}
