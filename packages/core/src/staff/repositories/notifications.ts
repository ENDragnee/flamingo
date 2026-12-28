import type { NotificationKind } from "@waldo/contracts";
import { conditionalUpdate, type Db, type RecordChanged, type Tx } from "@waldo/db";
import type { Result } from "@waldo/shared";

export const NOTIFICATION_SELECT = {
  id: true,
  recipientId: true,
  kind: true,
  title: true,
  body: true,
  href: true,
  createdAt: true,
} as const;

export interface NotificationRow {
  id: string;
  recipientId: string;
  kind: NotificationKind;
  title: string;
  body: string | null;
  href: string | null;
  createdAt: Date;
}

/** One notification's columns, as a write sets them. */
export interface NotificationData {
  recipientId: string;
  kind: NotificationKind;
  title: string;
  body: string | null;
  href: string | null;
  entityType: string | null;
  entityId: string | null;
  createdAt: Date;
}

/** Which undismissed notifications a dismissal closes, for every recipient. */
export interface NotificationEntity {
  kind: NotificationKind;
  entityType: string;
  entityId: string;
}

export function insertNotification(tx: Tx, data: NotificationData): Promise<NotificationRow> {
  return tx.notification.create({ data, select: NOTIFICATION_SELECT });
}

/** Dismisses every undismissed notification about this entity; returns each one's id and recipient. */
export function dismissMatching(
  tx: Tx,
  match: NotificationEntity,
  dismissedAt: Date,
): Promise<{ id: string; recipientId: string }[]> {
  return tx.notification.updateManyAndReturn({
    where: { ...match, dismissedAt: null },
    data: { dismissedAt },
    select: { id: true, recipientId: true },
  });
}

/** A recipient's undismissed notifications, newest first. */
export function inboxRows(
  db: Db | Tx,
  recipientId: string,
  limit: number,
): Promise<NotificationRow[]> {
  return db.notification.findMany({
    where: { recipientId, dismissedAt: null },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
    select: NOTIFICATION_SELECT,
  });
}

/** Dismisses one of a recipient's notifications while it is still undismissed. */
export function dismissOwn(
  tx: Tx,
  mine: { id: string; recipientId: string },
  dismissedAt: Date,
): Promise<Result<NotificationRow, RecordChanged>> {
  return conditionalUpdate(tx.notification, {
    where: { ...mine, dismissedAt: null },
    data: { dismissedAt },
    select: NOTIFICATION_SELECT,
  });
}

/** Whether the recipient has this notification, dismissed or not. */
export async function ownsNotification(
  tx: Tx,
  mine: { id: string; recipientId: string },
): Promise<boolean> {
  return (await tx.notification.count({ where: mine })) > 0;
}

/** Deletes notifications dismissed before `before`; returns how many went. */
export async function deleteDismissedBefore(db: Db | Tx, before: Date): Promise<number> {
  const { count } = await db.notification.deleteMany({ where: { dismissedAt: { lt: before } } });
  return count;
}
