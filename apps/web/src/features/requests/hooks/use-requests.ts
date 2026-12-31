"use client";

import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { listRequests, listRequestsQueryKey } from "@waldo/api-client";
import { useRef, useState } from "react";
import { SERVER_UNREACHABLE } from "@/shared/api-refusal";
import { useOwnPaceQuery } from "@/shared/own-pace.client";
import {
  isRefused,
  readPages,
  readProblem,
  type Filter,
  type Loaded,
  type More,
  type OpenCounts,
} from "../view-models/requests";

const countsKey = (staffId: string) => [...listRequestsQueryKey(), "counts", staffId];

/**
 * The requests of one view and kind, in the API's order, 50 a page, live
 * through the staff frame's one listener. The API works out each open
 * request's availability by itself, so they are read at most once every 3
 * seconds (EPIC-08/D15, ARCH-007 §7). One query holds every page loaded: a
 * live read takes them all again and changes them together. Give the
 * component that uses it a `key` of the filter: the pace starts anew with
 * each list. The answers hold guests' phones, so they are cached under the
 * person's id, as Next keeps the cache from one sign-in to the next.
 */
export function useRequests({ view, kind }: Filter, staffId: string) {
  const queryClient = useQueryClient();
  const query = { view, ...(kind !== "all" && { kind }) };
  const queryKey = [...listRequestsQueryKey({ query }), "pages", staffId];
  const wanted = useRef<More>(null);
  const [asked, setAsked] = useState(false);

  const { data, error, refetch, fetchStatus } = useOwnPaceQuery<Loaded>({
    queryKey,
    queryFn: async ({ signal }) => {
      const more = wanted.current;
      // A live read may take the place of this one: it then brings the next page as well.
      if (more) wanted.current = "with-the-rest";
      setAsked(more !== null);
      try {
        const loaded = await readPages(
          async (cursor) => {
            const { data: answer } = await listRequests({
              query: { ...query, ...(cursor && { cursor }) },
              signal,
              throwOnError: true,
            });
            return answer.data;
          },
          queryClient.getQueryData<Loaded>(queryKey),
          more,
        );
        // The newest answer counts for every view, so the chips keep it.
        if (!signal.aborted) {
          queryClient.setQueryData<OpenCounts | null>(
            countsKey(staffId),
            loaded.pages.at(-1)!.counts,
          );
        }
        return loaded;
      } catch (failure) {
        if (!signal.aborted && isRefused(failure)) {
          queryClient.setQueryData<OpenCounts | null>(countsKey(staffId), null);
        }
        throw failure;
      } finally {
        if (!signal.aborted) wanted.current = null;
      }
    },
  });

  const pages = isRefused(error) ? undefined : data?.pages;
  const loadingMore = asked && fetchStatus !== "idle";
  // With no connection the first read waits, and nothing would say so.
  const waitsForConnection = !data && fetchStatus === "paused";
  return {
    requests: pages?.flatMap((page) => page.requests),
    /** Why the last read failed. The requests of the one before stay, unless they may not be seen. */
    problem: waitsForConnection
      ? SERVER_UNREACHABLE
      : error
        ? readProblem(error, "Couldn't load the requests.")
        : null,
    retry: () => void refetch(),
    hasMore: pages !== undefined && pages.at(-1)?.nextCursor !== null,
    loadMore: () => {
      // A live read under way is started again with the next page, never dropped for it.
      const idle = queryClient.getQueryState(queryKey)?.fetchStatus === "idle";
      wanted.current = idle ? "next" : "with-the-rest";
      setAsked(true);
      void refetch();
    },
    loadingMore,
    moreProblem: data?.moreError
      ? readProblem(data.moreError, "Couldn't load more requests. Try again.")
      : null,
  };
}

/** The open requests by kind, from the last answer of any view. */
export function useOpenCounts(staffId: string): OpenCounts | undefined {
  const { data } = useQuery<OpenCounts | null>({
    queryKey: countsKey(staffId),
    queryFn: skipToken,
  });
  return data ?? undefined;
}
