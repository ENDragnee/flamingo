"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { getExceptionsReport, getExceptionsReportQueryKey } from "@waldo/api-client";
import type { Dates } from "@/shared/date-range";
import { NOT_LIVE } from "@/shared/own-pace.client";
import { exceptionsQuery, totalsOf, type ExceptionFilters } from "../view-models/exceptions";
import { isRefused, reportRefusalOf } from "../view-models/report";
import { NO_DATES } from "./use-reports";

/**
 * The exceptions of one filter, 50 a page. The cursor belongs to its filter,
 * so another one starts again. Not live, and not tried again by itself, as
 * the other reports (EPIC-07/D7).
 */
function usePages(dates: Dates | null, filters: ExceptionFilters, staffId: string) {
  const query = exceptionsQuery(dates ?? NO_DATES, filters);
  const {
    data,
    error,
    refetch,
    isFetching,
    isRefetching,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
  } = useInfiniteQuery({
    queryKey: [...getExceptionsReportQueryKey({ query }), "pages", staffId],
    queryFn: async ({ pageParam, signal }) =>
      (
        await getExceptionsReport({
          query: { ...query, ...(pageParam && { cursor: pageParam }) },
          signal,
          throwOnError: true,
        })
      ).data.data,
    initialPageParam: null as string | null,
    getNextPageParam: ({ nextCursor }) => nextCursor,
    enabled: dates !== null,
    meta: NOT_LIVE,
    staleTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  });
  // Rows they may no longer see go; a page that did not come leaves the rest.
  const pages = isRefused(error) ? undefined : data?.pages;
  const onMore = isFetchNextPageError && pages !== undefined;
  return {
    rows: pages?.flatMap(({ exceptions }) => exceptions),
    totals: pages?.[0]?.totals,
    refusal:
      error && !isFetching && !onMore
        ? reportRefusalOf(error, "Couldn't load the exceptions.")
        : null,
    reading: isRefetching,
    read: () => void refetch(),
    hasMore: pages !== undefined && hasNextPage,
    loadMore: () => void fetchNextPage(),
    loadingMore: isFetchingNextPage,
    moreRefusal: onMore
      ? reportRefusalOf(error, "Couldn't load more exceptions. Try again.").message
      : null,
  };
}

/**
 * The exceptions that match, newest first, and every kind's count and total
 * (EPIC-07/D11). The API totals only the kinds it was asked for, so with one
 * chosen the others keep theirs from the read of all of them.
 */
export function useExceptions(dates: Dates | null, filters: ExceptionFilters, staffId: string) {
  const one = filters.kind !== "";
  const every = usePages(dates, { ...filters, kind: "" }, staffId);
  const chosen = usePages(one ? dates : null, filters, staffId);
  const list = one ? chosen : every;
  return {
    ...list,
    totals: totalsOf(every.totals, one ? chosen.totals : undefined),
    reading: every.reading || (one && chosen.reading),
    read: () => {
      every.read();
      if (one) chosen.read();
    },
  };
}
