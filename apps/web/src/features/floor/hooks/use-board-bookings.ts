"use client";

import { useQuery } from "@tanstack/react-query";
import { ApiError, listUpcomingReservationsOptions } from "@waldo/api-client";
import { useMemo } from "react";
import { venueClock } from "@/shared/venue-clock";
import { boardBookings, NO_BOOKINGS } from "../view-models/reservations";

const isRefused = (error: unknown): boolean => error instanceof ApiError && error.status === 403;

/**
 * The reservations the table board shows (EPIC-05/D11), live through the
 * staff frame's one listener (ARCH-007 §7). Nothing is asked for unless
 * `enabled`: the person has the Reservations screen, with the `lounge` flag
 * on (D12). The board never waits for them.
 */
export function useBoardBookings(enabled: boolean, timeZone: string) {
  const { data, error, failureReason } = useQuery({
    ...listUpcomingReservationsOptions(),
    enabled,
  });
  // The cache may hold what was read before the lounge was switched off, or
  // by the person signed in here before. `failureReason` is known before the
  // retries are over, and `error` is kept while the next read is under way.
  const refused = isRefused(error) || isRefused(failureReason);
  const answer = enabled && !refused ? data?.data : undefined;
  return {
    bookings: useMemo(
      () => (answer ? boardBookings(answer, venueClock(timeZone)) : NO_BOOKINGS),
      [answer, timeZone],
    ),
    /** They could not be read, so no booking shows though there may be some. */
    failed: enabled && !refused && !data && error !== null,
  };
}
