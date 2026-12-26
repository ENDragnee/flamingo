import type { NotificationKind, NotificationView, RealtimeEvent } from "@waldo/contracts";
import { userTopic } from "@waldo/contracts";
import { conditionalUpdate, withTx, type Tx } from "@waldo/db";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";

/** What another module asks to tell one staff member (EPIC-03/D7). */
export interface NewNotification {
  recipientId: string;
  kind: NotificationKind;
  title: string;
  body?: string;
  /** The staff screen to open, such as `/floor/bills/<id>`. */
  href?: string;
  /** What it is about, so a later change can dismiss it (`ticket`, `table-call`). */
  entityType?: string;
  entityId?: string;
}

/** Which undismissed notifications `Notifier.dismiss` closes, for every recipient. */
export interface NotificationMatch {
  kind: NotificationKind;
  entityType: string;
  entityId: string;
}

/**
 * Writes and dismisses notifications inside another use case's transaction,
 * and adds `notification.changed` on `user:{recipient}` for each row in that
 * same transaction, so the signals are sent once it commits and never if it
 * rolls back or the use case refuses (`withTx` in `@waldo/db`):
 *
 *   const notices = notifier(ctx);
 *   const result = await withTx(ctx.db, async (tx) => {
 *     // … the use case's own writes …
 *     await notices.notify(tx, { recipientId, kind: "ticket_ready", title, href });
 *     return ok(view);
 *   });
 *   if (result.ok) await notices.cleared(); // after commit, before answering
 */
export interface Notifier {
  /** Inserts one notification through `tx`, and signals its recipient. */
  notify(tx: Tx, input: NewNotification): Promise<NotificationView>;
  /** Dismisses every undismissed match through `tx`, and signals each recipient; returns how many. */
  dismiss(tx: Tx, match: NotificationMatch): Promise<number>;
  /**
   * Clears the cached inbox of everyone written to or dismissed for so far
   * (`ctx.cache`). Await it once the transaction has committed.
   */
  cleared(): Promise<void>;
}

const SELECT = {
  id: true,
  recipientId: true,
  kind: true,
  title: true,
  body: true,
  href: true,
  createdAt: true,
} as const;

interface NotificationRow {
  id: string;
  recipientId: string;
  kind: NotificationKind;
  title: string;
  body: string | null;
  href: string | null;
  createdAt: Date;
}

const NOT_FOUND: DomainError = { code: "not_found", message: "No such notification" };

/** Needs only the clock and the signals, so a guest's request (no actor) can use it too. */
export function notifier(ctx: Pick<Ctx, "clock" | "events" | "cache">): Notifier {
  const recipients = new Set<string>();
  return {
    async notify(tx, input) {
      const row = await tx.notification.create({
        data: {
          recipientId: input.recipientId,
          kind: input.kind,
          title: input.title,
          body: input.body ?? null,
          href: input.href ?? null,
          entityType: input.entityType ?? null,
          entityId: input.entityId ?? null,
          createdAt: ctx.clock.now(),
        },
        select: SELECT,
      });
      const view = toView(row);
      recipients.add(row.recipientId);
      ctx.events.add(userTopic(row.recipientId), notificationWritten(view));
      return view;
    },
    async dismiss(tx, match) {
      const rows = await tx.notification.updateManyAndReturn({
        where: { ...match, dismissedAt: null },
        data: { dismissedAt: ctx.clock.now() },
        select: { id: true, recipientId: true },
      });
      for (const { recipientId, id } of rows) {
        recipients.add(recipientId);
        ctx.events.add(userTopic(recipientId), notificationDismissed(id));
      }
      return rows.length;
    },
    async cleared() {
      const userIds = [...recipients];
      recipients.clear();
      if (userIds.length > 0) {
        await ctx.cache.invalidate(
          ...userIds.map((userId) => ({ kind: "inbox" as const, userId })),
        );
      }
    },
  };
}

/**
 * The caller's notifications that are not dismissed, newest first (the
 * inbox). They are the caller's own, so no permission is checked. The app
 * caches the answer per person; every write that changes it clears that.
 */
export async function listNotifications(ctx: Ctx, limit = 100): Promise<NotificationView[]> {
  const rows = await ctx.db.notification.findMany({
    where: { recipientId: ctx.actor.id, dismissedAt: null },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
    select: SELECT,
  });
  return rows.map(toView);
}

/**
 * Dismisses one of the caller's own notifications. Someone else's answers
 * `not_found`, as if it did not exist; one already dismissed answers
 * `record_changed`.
 */
export async function dismissNotification(
  ctx: Ctx,
  id: string,
): Promise<Result<NotificationView, DomainError>> {
  if (!isUuid(id)) return err(NOT_FOUND);
  const result = await withTx(
    ctx.db,
    async (tx): Promise<Result<NotificationView, DomainError>> => {
      const mine = { id, recipientId: ctx.actor.id };
      const changed = await conditionalUpdate(tx.notification, {
        where: { ...mine, dismissedAt: null },
        data: { dismissedAt: ctx.clock.now() },
        select: SELECT,
      });
      if (!changed.ok) {
        return (await tx.notification.count({ where: mine })) > 0 ? changed : err(NOT_FOUND);
      }
      // The inbox on the caller's other screens drops it too.
      ctx.events.add(userTopic(ctx.actor.id), notificationDismissed(id));
      return ok(toView(changed.value));
    },
  );
  // After commit, so the caller's next read of the inbox misses the cache.
  if (result.ok) await ctx.cache.invalidate({ kind: "inbox", userId: ctx.actor.id });
  return result;
}

/**
 * `notification.changed` for a new notification, carrying it: it goes only
 * to its recipient's own topic, so their inbox adds it without a refetch.
 */
function notificationWritten(notification: NotificationView): RealtimeEvent {
  return { type: "notification.changed", id: notification.id, notification };
}

/** `notification.changed` for a dismissed notification: the inbox drops it. */
function notificationDismissed(id: string): RealtimeEvent {
  return { type: "notification.changed", id, dismissed: true };
}

function toView(row: NotificationRow): NotificationView {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    href: row.href,
    createdAt: row.createdAt.toISOString(),
  };
}
