import type { QueryClient } from "@tanstack/react-query";
import { listNotificationsQueryKey } from "@waldo/api-client";
import type { NotificationView, RealtimeEvent } from "@waldo/contracts";

/** What `GET /api/v1/notifications` answers, as the query cache holds it. */
interface InboxAnswer {
  data: NotificationView[];
}

/** How many dismissed ids are remembered; older ones are long past any repeat. */
const DISMISSED_KEPT = 500;

/**
 * The inbox after a `notification.changed` that carries its data (a
 * signal on the listener's own topic): a new notification is added, newest
 * first, and a dismissed one removed. Signals may arrive twice or late
 * (the outbox sends at least once), so this is safe to repeat: an id is
 * added once, and an id once dismissed (`dismissed`, which this updates)
 * is never added back.
 */
export function applyNotificationSignal(
  inbox: readonly NotificationView[],
  event: Extract<RealtimeEvent, { type: "notification.changed" }>,
  dismissed: Set<string>,
): NotificationView[] {
  if (event.dismissed) {
    dismissed.add(event.id);
    if (dismissed.size > DISMISSED_KEPT) dismissed.delete(dismissed.values().next().value!);
    return inbox.filter(({ id }) => id !== event.id);
  }
  const added = event.notification;
  if (!added || dismissed.has(added.id) || inbox.some(({ id }) => id === added.id)) {
    return [...inbox];
  }
  return [added, ...inbox].sort(
    (a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
  );
}

/** The ids dismissed while this page is open. */
const dismissedOnThisPage = new Set<string>();

/**
 * Applies a signal that carries the listener's own data straight to the
 * query cache. True when it did, so the screen needs no refetch for it;
 * false for a plain `{ type, id }` signal.
 */
export function applyLivePayload(queryClient: QueryClient, event: RealtimeEvent): boolean {
  if (event.type !== "notification.changed" || (!event.notification && !event.dismissed)) {
    return false;
  }
  queryClient.setQueryData<InboxAnswer>(listNotificationsQueryKey(), (answer) => {
    // Run with no inbox loaded too, so a dismissal is remembered.
    const data = applyNotificationSignal(answer?.data ?? [], event, dismissedOnThisPage);
    return answer && { data };
  });
  return true;
}
