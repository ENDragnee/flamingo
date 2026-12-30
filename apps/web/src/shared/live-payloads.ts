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
  return [added, ...inbox].sort(newestFirst);
}

/** The inbox's order, as the server lists it. */
export const newestFirst = (a: NotificationView, b: NotificationView): number =>
  b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);

/** The ids dismissed while this page is open. */
const dismissedOnThisPage = new Set<string>();

/**
 * How long a notification that came by signal is added to answers without
 * it: as long as the server may answer from its own cached inbox
 * (`INBOX_CACHE_TTL_MS` in `server/inbox-cache.ts`), and a little more.
 */
const ARRIVAL_KEPT_MS = 65_000;

/** What came by signal lately, for the answers to reads that began before it. */
const arrivals = new WeakMap<QueryClient, { notification: NotificationView; at: number }[]>();

/** Whose inbox the cache holds. */
const owners = new WeakMap<QueryClient, string>();

/**
 * Empties the cached inbox when it is someone else's. Next keeps the staff
 * frame, and with it the query cache, when one person signs out and another
 * signs in on the same browser. Safe to repeat.
 */
export function claimInbox(queryClient: QueryClient, staffId: string): void {
  const owner = owners.get(queryClient);
  owners.set(queryClient, staffId);
  if (owner === undefined || owner === staffId) return;
  arrivals.delete(queryClient);
  queryClient.removeQueries({ queryKey: listNotificationsQueryKey() });
}

/**
 * The inbox as the server answered a read asked for at `askedAt`, with what
 * the signals said meanwhile: an answer can be older than they are, and it
 * replaces the cached inbox. Without this a notification that arrives during
 * a read is lost, and one dismissed during it comes back.
 */
export function inboxAfterRead(
  queryClient: QueryClient,
  answer: InboxAnswer,
  askedAt: number,
): InboxAnswer {
  const recent = (arrivals.get(queryClient) ?? []).filter(
    ({ at }) => at > askedAt - ARRIVAL_KEPT_MS,
  );
  arrivals.set(queryClient, recent);
  const data = recent.reduce<NotificationView[]>(
    (inbox, { notification }) =>
      applyNotificationSignal(
        inbox,
        { type: "notification.changed", id: notification.id, notification },
        dismissedOnThisPage,
      ),
    answer.data.filter(({ id }) => !dismissedOnThisPage.has(id)),
  );
  return { data };
}

/**
 * Applies a signal that carries the listener's own data straight to the
 * query cache. True when it did, so the screen needs no refetch for it;
 * false for a plain `{ type, id }` signal.
 */
export function applyLivePayload(queryClient: QueryClient, event: RealtimeEvent): boolean {
  if (event.type !== "notification.changed" || (!event.notification && !event.dismissed)) {
    return false;
  }
  const { notification } = event;
  if (notification) {
    const recent = arrivals.get(queryClient) ?? [];
    arrivals.set(queryClient, [...recent, { notification, at: Date.now() }]);
  }
  const queryKey = listNotificationsQueryKey();
  queryClient.setQueryData<InboxAnswer>(queryKey, (answer) => {
    // Run with no inbox loaded too, so a dismissal is remembered.
    const data = applyNotificationSignal(answer?.data ?? [], event, dismissedOnThisPage);
    return answer && { data };
  });
  // A read still under way adds it (`inboxAfterRead`); one that failed is made again.
  const state = queryClient.getQueryState(queryKey);
  if (notification && state?.status === "error" && state.data === undefined) {
    void queryClient.invalidateQueries({ queryKey });
  }
  return true;
}
