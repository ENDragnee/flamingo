"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  dismissNotification,
  listNotifications,
  listNotificationsOptions,
} from "@waldo/api-client";
import type { NotificationView } from "@waldo/contracts";
import { useEffect, useRef, useState } from "react";
import { isGone } from "@/shared/api-refusal";
import { applyLivePayload, claimInbox, inboxAfterRead } from "@/shared/live-payloads";
import { dismissRefusalOf, type Held } from "../view-models/inbox";

/** The person's notifications, newest first; `undefined` until they are known. */
export function useInbox(staffId: string) {
  const queryClient = useQueryClient();
  // Before the first read of the cache, which may still hold someone else's.
  useState(() => claimInbox(queryClient, staffId));
  const { data, errorUpdateCount, refetch } = useQuery({
    ...listNotificationsOptions(),
    queryFn: async ({ signal }) => {
      const askedAt = Date.now();
      const { data: answer } = await listNotifications({ signal, throwOnError: true });
      return inboxAfterRead(queryClient, answer, askedAt);
    },
  });
  return {
    inbox: data?.data,
    /** It was never read. Stays true while it is tried again, so the notice doesn't blink. */
    failed: data === undefined && errorUpdateCount > 0,
    retry: () => void refetch(),
  };
}

/** How long the list keeps still after a tap: longer than a double tap takes. */
const STILL_MS = 600;

/**
 * Dismisses notifications, several at once if tapped quickly. A dismissed one
 * is `held` in its place until the taps stop, so the next one never moves up
 * under the thumb.
 */
export function useDismiss() {
  const queryClient = useQueryClient();
  const [held, setHeld] = useState<readonly Held[]>([]);
  const [refusals, setRefusals] = useState<Readonly<Record<string, string | undefined>>>({});
  // Read at the tap: two can come before React has drawn the first.
  const sent = useRef(new Set<string>());

  const gone = ({ id }: NotificationView) => {
    // As the signal says it, so no late answer or signal brings it back.
    applyLivePayload(queryClient, { type: "notification.changed", id, dismissed: true });
    setHeld((now) => now.map((one) => (one.notification.id === id ? { ...one, done: true } : one)));
  };

  const { mutate } = useMutation({
    mutationFn: ({ id }: NotificationView) =>
      dismissNotification({ path: { id }, throwOnError: true }),
    // Offline it fails at once and says so, instead of waiting for a connection.
    networkMode: "always",
    onSuccess: (_, notification) => gone(notification),
    onError: (error, notification) => {
      // Dismissed on another device, or with what it was about.
      if (isGone(error)) return gone(notification);
      const { id } = notification;
      sent.current.delete(id);
      setHeld((now) => now.filter((one) => one.notification.id !== id));
      setRefusals((now) => ({ ...now, [id]: dismissRefusalOf(error).message }));
    },
  });

  const dismiss = (notification: NotificationView) => {
    const { id } = notification;
    if (sent.current.has(id)) return;
    sent.current.add(id);
    setRefusals((now) => ({ ...now, [id]: undefined }));
    setHeld((now) => [...now, { notification, done: false }]);
    mutate(notification);
  };

  useEffect(() => {
    if (!held.some(({ done }) => done)) return;
    const release = setTimeout(() => setHeld((now) => now.filter(({ done }) => !done)), STILL_MS);
    return () => clearTimeout(release);
  }, [held]);

  return {
    dismiss,
    held,
    /** Why a notification is still here after "Dismiss", by its id. */
    refusals,
    /** Any tap on the list, which then keeps still a little longer. */
    onTap: () => setHeld((now) => (now.length > 0 ? [...now] : now)),
  };
}
