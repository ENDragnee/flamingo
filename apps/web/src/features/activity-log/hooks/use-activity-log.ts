"use client";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
  getAuditEntry,
  getAuditEntryQueryKey,
  listAuditActors,
  listAuditActorsQueryKey,
  listAuditEntries,
  listAuditEntriesQueryKey,
} from "@waldo/api-client";
import { useEffect, useState } from "react";
import { useOwnPaceQuery } from "@/shared/own-pace.client";
import { logRefusalOf, type LogQuery } from "../view-models/filters";

/** `value` once it has stayed the same for a moment: a date being typed is not sent at every key. */
export function useSettled<T>(value: T, ms = 400): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/**
 * The entries that match, newest first, 50 a page. The cursor belongs to its
 * filters, so other filters start again. `today` is the date shown while none
 * is sent: at midnight the list is read again. Next keeps the query cache when
 * one person signs out and another signs in, so each person's answers are
 * cached under their own id. Nothing is tried again by itself: a query that
 * took too long would only take as long again.
 */
export function useActivityLog(
  query: LogQuery,
  { staffId, today, enabled }: { staffId: string; today: string; enabled: boolean },
) {
  const {
    data,
    error,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
  } = useInfiniteQuery({
    queryKey: [
      ...listAuditEntriesQueryKey({ query }),
      "pages",
      staffId,
      query.from === undefined ? today : null,
    ],
    queryFn: async ({ pageParam, signal }) =>
      (
        await listAuditEntries({
          query: { ...query, ...(pageParam && { cursor: pageParam }) },
          signal,
          throwOnError: true,
        })
      ).data.data,
    initialPageParam: null as string | null,
    getNextPageParam: ({ nextCursor }) => nextCursor,
    enabled,
    retry: false,
  });
  return {
    entries: data?.pages.flatMap((page) => page.entries),
    refusal: error && !data ? logRefusalOf(error, "Couldn't load the activity log.") : null,
    retry: () => void refetch(),
    hasMore: hasNextPage,
    loadMore: () => void fetchNextPage(),
    loadingMore: isFetchingNextPage,
    moreRefusal: isFetchNextPageError
      ? logRefusalOf(error, "Couldn't load more entries. Try again.").message
      : null,
  };
}

/**
 * The newest `count` entries since `from`, for the Overview (EPIC-07/D17). The
 * log has no signal of its own, so they are read at the Overview's pace
 * (EPIC-07/D7): most signals come from a write that the log records too.
 */
export function useLatestEntries(
  { from, count }: { from: string; count: number },
  staffId: string,
) {
  const query = { from };
  const { data, error, refetch } = useOwnPaceQuery({
    queryKey: [...listAuditEntriesQueryKey({ query }), "latest", staffId],
    queryFn: async ({ signal }) =>
      (await listAuditEntries({ query, signal, throwOnError: true })).data.data.entries,
  });
  return {
    entries: data?.slice(0, count),
    refusal:
      error && !data ? logRefusalOf(error, "Couldn't load the latest activity.").message : null,
    retry: () => void refetch(),
  };
}

/** Every staff account, for the filter. */
export function useActors(staffId: string) {
  const { data, isError } = useQuery({
    queryKey: [...listAuditActorsQueryKey(), staffId],
    queryFn: async ({ signal }) =>
      (await listAuditActors({ signal, throwOnError: true })).data.data.actors,
  });
  return { actors: data ?? [], failed: isError && !data };
}

/** One entry with its changes and its request. An entry never changes, so it is read once. */
export function useEntryDetails(id: string, staffId: string) {
  const { data, error, refetch } = useQuery({
    queryKey: [...getAuditEntryQueryKey({ path: { id } }), staffId],
    queryFn: async ({ signal }) =>
      (await getAuditEntry({ path: { id }, signal, throwOnError: true })).data.data,
    staleTime: Infinity,
    retry: false,
  });
  return {
    details: data,
    refusal: error && !data ? logRefusalOf(error, "Couldn't load this entry.").message : null,
    retry: () => void refetch(),
  };
}
