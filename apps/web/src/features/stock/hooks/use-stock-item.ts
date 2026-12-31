"use client";

import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getStockItem,
  listStockItemsQueryKey,
  listStockMovements,
  type ListStockItemsResponse,
  type StockItem,
} from "@waldo/api-client";
import { OWN_PACE, useOwnPace } from "@/shared/own-pace.client";
import { historyRefusalOf, type HistoryFilter } from "../view-models/history";
import { ARCHIVED, stockItemKey } from "./use-stock";

/**
 * How the open item is read: again each time it is opened, as a low-stock
 * alert is about now, and refused at once with no connection instead of
 * waiting unsaid. "Try again" is the person's.
 */
const READ = { staleTime: 0, retry: false, networkMode: "always" } as const;

/** One stock item, live or archived, of any station the person may see (EPIC-09/D14). */
export function useStockItem(id: string) {
  const queryClient = useQueryClient();
  const { data, error, refetch } = useQuery<StockItem>({
    ...READ,
    queryKey: stockItemKey(id),
    queryFn: async ({ signal }) =>
      (await getStockItem({ path: { id }, signal, throwOnError: true })).data.data,
    // As the list has it, until it is read.
    placeholderData: () =>
      [undefined, ARCHIVED]
        .flatMap(
          (list) =>
            queryClient.getQueryData<ListStockItemsResponse>(listStockItemsQueryKey(list))?.data
              .items ?? [],
        )
        .find((item) => item.id === id),
  });
  return { item: data, error, retry: () => void refetch() };
}

/**
 * The item's movements, newest first, 50 a page (EPIC-09/D14). Each kind is
 * a list of its own. After a write every page that was loaded is read again,
 * so the amounts after each row still add up. On live signals that is done at
 * a pace of its own (ARCH-007 §7): it is one request per page, and a signal
 * must not stop the page someone just asked for.
 */
export function useStockHistory(id: string, filter: HistoryFilter) {
  const history = useInfiniteQuery({
    ...READ,
    meta: OWN_PACE,
    queryKey: [...listStockItemsQueryKey(), "history", id, filter],
    queryFn: async ({ pageParam, signal }) =>
      (
        await listStockMovements({
          path: { id },
          query: {
            ...(filter !== "all" && { kinds: filter }),
            ...(pageParam && { cursor: pageParam }),
          },
          signal,
          throwOnError: true,
        })
      ).data.data,
    initialPageParam: null as string | null,
    getNextPageParam: ({ nextCursor }) => nextCursor,
  });
  useOwnPace(history);
  const { data, error, refetch, fetchNextPage, isFetchNextPageError } = history;

  const loadMore = async () => {
    // The page asked for goes first: it stops a read under way, which is then done again.
    const stopped = history.isFetching;
    const { isFetchNextPageError: refused } = await fetchNextPage();
    if (stopped && !refused) void refetch();
  };
  return {
    movements: data?.pages.flatMap((page) => page.movements),
    refusal: error && !data ? historyRefusalOf(error, "Couldn't load the history.") : null,
    retry: () => void refetch(),
    hasMore: history.hasNextPage,
    loadMore: () => void loadMore(),
    loadingMore: history.isFetchingNextPage,
    moreRefusal: isFetchNextPageError
      ? historyRefusalOf(error, "Couldn't load more of the history. Try again.")
      : null,
  };
}
