"use client";

import { notifyManager, useQueryClient } from "@tanstack/react-query";
import { getDashboard, getDashboardQueryKey, listNotificationsQueryKey } from "@waldo/api-client";
import type { NotificationView } from "@waldo/contracts";
import { useCallback, useSyncExternalStore } from "react";
import { useOwnPaceQuery } from "@/shared/own-pace.client";
import { dashboardRefusal, isRefused } from "../view-models/overview";

/**
 * The dashboard's figures, live at EPIC-07/D7's pace. Next keeps the query
 * cache when one person signs out and another signs in, so each person's
 * answer is cached under their own id.
 */
export function useDashboard(staffId: string) {
  const { data, error, refetch } = useOwnPaceQuery({
    queryKey: [...getDashboardQueryKey(), staffId],
    queryFn: async ({ signal }) => (await getDashboard({ signal, throwOnError: true })).data.data,
  });
  return {
    dashboard: isRefused(error) ? undefined : data,
    /** Why the last read failed. The figures of the one before stay, unless they may not be seen. */
    refusal: error ? dashboardRefusal(error) : null,
    retry: () => void refetch(),
  };
}

const NONE: readonly NotificationView[] = [];

/**
 * The notifications that say a discount waits, each with its bill: the only
 * way to the bills to approve, as the dashboard has just their count. They are
 * the frame's inbox, which keeps itself current (ARCH-007 §14), so it is only
 * looked at here: a second query on it would replace how the inbox is read.
 */
export function useDiscountNotices(): readonly NotificationView[] {
  const queryClient = useQueryClient();
  const subscribe = useCallback(
    (changed: () => void) =>
      queryClient.getQueryCache().subscribe(notifyManager.batchCalls(changed)),
    [queryClient],
  );
  const inbox = useSyncExternalStore(
    subscribe,
    () => queryClient.getQueryData<{ data: NotificationView[] }>(listNotificationsQueryKey())?.data,
    () => undefined,
  );
  return inbox?.filter(({ kind, href }) => kind === "discount_needs_approval" && href) ?? NONE;
}
