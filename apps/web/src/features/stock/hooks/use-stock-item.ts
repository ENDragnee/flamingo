"use client";

import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getStockItem,
  listStockItemsQueryKey,
  listStockMovements,
  type ListStockItemsResponse,
  type StockItem,
} from "@waldo/api-client";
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
 * so the amounts after each row still add up.
 */
export function useStockHistory(id: string, filter: HistoryFilter) {
  const {
    data,
    error,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
  } = useInfiniteQuery({
    ...READ,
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
  return {
    movements: data?.pages.flatMap((page) => page.movements),
    refusal: error && !data ? historyRefusalOf(error, "Couldn't load the history.") : null,
    retry: () => void refetch(),
    hasMore: hasNextPage,
    loadMore: () => void fetchNextPage(),
    loadingMore: isFetchingNextPage,
    moreRefusal: isFetchNextPageError
      ? historyRefusalOf(error, "Couldn't load more of the history. Try again.")
      : null,
  };
}
