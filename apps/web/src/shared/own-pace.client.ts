"use client";

import {
  useQuery,
  type QueryClient,
  type QueryFunction,
  type QueryKey,
} from "@tanstack/react-query";
import { useEffect, useRef } from "react";

/** A read starts at most this often, however many signals come (EPIC-07/D7). */
export const AT_MOST_EVERY_MS = 3_000;
/** It is read again after this long with no signal: a ticket becomes late without one. */
export const AT_LEAST_EVERY_MS = 60_000;
/** A read that has taken this long hangs, and is started again. */
const HANGS_AFTER_MS = 20_000;

/** The `meta` of a query that `useOwnPace` reads: a signal does not have it read at once. */
export const OWN_PACE = { ownPace: true };
/**
 * The `meta` of a query that is not live (EPIC-07/D7): a signal does not have
 * it read again, and nothing tells it of one.
 */
export const NOT_LIVE = OWN_PACE;

/** What the open queries with a pace of their own do on a signal. */
const listening = new Set<() => void>();

/**
 * Refetches the open screen's queries for `useLiveRefresh`, on a signal and on
 * each connection. The queries with a pace of their own are only told.
 */
export function refetchLive(queryClient: QueryClient): Promise<void> {
  for (const tell of listening) tell();
  return queryClient.invalidateQueries({ predicate: ({ meta }) => meta?.["ownPace"] !== true });
}

/**
 * A query too heavy to read on every signal (EPIC-07/D7): the frame's one
 * listener tells it of each, it is read at most once every 3 seconds, and the
 * last signal is always followed by a read. With no signal it is read every 60
 * seconds. A read under way is left to finish, as cancelling it for each
 * signal could leave a slow one with no answer. Next keeps a screen someone
 * has left, with its effects stopped: it reads nothing then, and at once when
 * it is shown again.
 */
export function useOwnPaceQuery<T>(options: { queryKey: QueryKey; queryFn: QueryFunction<T> }) {
  const query = useQuery({
    ...options,
    meta: OWN_PACE,
    staleTime: 0,
    refetchOnWindowFocus: false,
    // The next read comes by itself, and one that took too long would only do so again.
    retry: false,
  });
  useOwnPace(query);
  return query;
}

/**
 * Reads a query at the pace of `useOwnPaceQuery`, for one that is made another
 * way (an infinite one). Give the query `meta: OWN_PACE`, and no retry.
 */
export function useOwnPace({
  refetch,
  isFetching,
}: {
  refetch: () => Promise<unknown>;
  isFetching: boolean;
}) {
  const reading = useRef(isFetching);
  useEffect(() => {
    reading.current = isFetching;
  }, [isFetching]);

  useEffect(() => {
    // The screen reads as it is shown.
    let startedAt = Date.now();
    let signalled = false;
    let timer: ReturnType<typeof setTimeout>;

    const read = () => {
      if (reading.current && Date.now() - startedAt < HANGS_AFTER_MS) {
        timer = setTimeout(read, AT_MOST_EVERY_MS);
        return;
      }
      startedAt = Date.now();
      signalled = false;
      timer = setTimeout(read, AT_LEAST_EVERY_MS);
      void refetch();
    };
    const tell = () => {
      if (signalled) return;
      signalled = true;
      clearTimeout(timer);
      timer = setTimeout(read, Math.max(0, startedAt + AT_MOST_EVERY_MS - Date.now()));
    };

    timer = setTimeout(read, AT_LEAST_EVERY_MS);
    listening.add(tell);
    return () => {
      listening.delete(tell);
      clearTimeout(timer);
    };
  }, [refetch]);
}
