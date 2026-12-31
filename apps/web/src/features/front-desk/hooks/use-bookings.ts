"use client";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
  getBooking,
  getBookingQueryKey,
  listBookings,
  listBookingsQueryKey,
  type BookingListView,
} from "@waldo/api-client";
import { useEffect, useState } from "react";
import { isUnanswered } from "@/shared/api-refusal";

/** `value` once it has stayed the same for a moment, so a search is not sent at every letter. */
export function useSettled(value: string, ms = 300): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/**
 * One view's bookings that match `search`, in the server's order. Only Past
 * comes in pages. They hold guests' phones, and Next keeps the query cache
 * when one person signs out and another signs in, so each person's answers
 * are cached under their own id.
 */
export function useBookings(view: BookingListView, search: string, staffId: string) {
  const query = { view, ...(search && { q: search }) };
  const { data, error, hasNextPage, fetchNextPage, isFetchingNextPage, isFetchNextPageError } =
    useInfiniteQuery({
      queryKey: [...listBookingsQueryKey({ query }), "pages", staffId],
      queryFn: async ({ pageParam, signal }) =>
        (
          await listBookings({
            query: { ...query, ...(pageParam && { cursor: pageParam }) },
            signal,
            throwOnError: true,
          })
        ).data.data,
      initialPageParam: null as string | null,
      getNextPageParam: ({ nextCursor }) => nextCursor,
    });
  return {
    bookings: data?.pages.flatMap((page) => page.bookings),
    error: data ? null : error,
    hasMore: hasNextPage,
    loadMore: () => void fetchNextPage(),
    loadingMore: isFetchingNextPage,
    moreFailed: isFetchNextPageError,
  };
}

export const bookingKey = (id: string, staffId: string) => [
  ...getBookingQueryKey({ path: { id } }),
  staffId,
];

/** One booking with the guest's contact, cached for this person only, as above. */
export function useBooking(id: string, staffId: string) {
  const { data, error } = useQuery({
    queryKey: bookingKey(id, staffId),
    queryFn: async ({ signal }) =>
      (await getBooking({ path: { id }, signal, throwOnError: true })).data.data,
    // An answer such as "No such booking" stays the same.
    retry: (failures, failure) => isUnanswered(failure) && failures < 3,
  });
  return { booking: data, error: data ? null : error };
}
