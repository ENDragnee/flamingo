"use client";

import { useQuery } from "@tanstack/react-query";
import { getRoomBoardOptions, getRoomBoardQueryKey } from "@waldo/api-client";

/**
 * The room board, live through the staff frame's one listener (ARCH-007 §7).
 *
 * The balances are there for some people only, and Next keeps the query cache
 * when one person signs out and another signs in, so each person's answer is
 * cached under their own id.
 */
export function useRoomBoard(staffId: string) {
  const { data, error, isFetchedAfterMount } = useQuery({
    ...getRoomBoardOptions(),
    queryKey: [...getRoomBoardQueryKey(), staffId] as unknown as ReturnType<
      typeof getRoomBoardQueryKey
    >,
    // No signal says that the check-in and check-out times changed (EPIC-06/D23),
    // or that a guest is overdue by now, so it is read each time the screen opens.
    staleTime: 0,
  });
  return {
    board: data?.data,
    error: data ? null : error,
    /** It was read since this opened, so its dates are not an old answer's. */
    fresh: isFetchedAfterMount,
  };
}
