"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  getTableBoardOptions,
  listReservations,
  listReservationsQueryKey,
  type ReservationListView,
} from "@waldo/api-client";
import { useMemo } from "react";
import { waitersOf } from "../view-models/reservations";

/**
 * One view's reservations, in the server's order, and every view's count.
 * They are live through the staff frame's one listener (ARCH-007 §7).
 *
 * The answer has the guests' phones for some people only, and Next keeps the
 * query cache when one person signs out and another signs in, so each
 * person's answers are cached under their own id.
 */
export function useReservations(view: ReservationListView, staffId: string) {
  const { data, error, isPlaceholderData } = useQuery({
    queryKey: [...listReservationsQueryKey({ query: { view } }), staffId],
    queryFn: async ({ signal }) =>
      (await listReservations({ query: { view }, signal, throwOnError: true })).data,
    // The chips keep their counts while another view is read.
    placeholderData: keepPreviousData,
  });
  return {
    counts: data?.data.counts,
    /** `undefined` until this view's own are known. */
    reservations: isPlaceholderData ? undefined : data?.data.reservations,
    error: data ? null : error,
  };
}

/**
 * Who serves each table, for a waiter: a reservation does not say. Read from
 * the table board, which every waiter may see.
 */
export function useTableWaiters(enabled: boolean) {
  const { data, error } = useQuery({ ...getTableBoardOptions(), enabled });
  const board = data?.data;
  return {
    waiters: useMemo(() => board && waitersOf(board), [board]),
    failed: !board && error !== null,
  };
}
