"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  listSeatableTablesOptions,
  listStaffOptions,
  seatReservation,
  type Reservation,
  type SeatReservation,
} from "@waldo/api-client";
import { useMemo } from "react";
import { isUnanswered } from "@/shared/api-refusal";
import type { QueueOutcome } from "@/shared/queue-action.client";
import type { SeatingBooking } from "@/shared/seat-reservation";
import { sendStep } from "@/shared/send-step";
import { useSheetAction } from "@/shared/sheet-action.client";
import { activeWaiters } from "@/shared/waiters";
import { seatingProblem } from "../view-models/seating";

/** Every open list: the reservation, the free tables, the board and the bills all change. */
const EVERYTHING = [] as const;

/** An answer such as "not booked any more" stays the same. */
const retry = (failures: number, error: unknown) => isUnanswered(error) && failures < 2;

/** The tables a booking may be seated at now, live while `enabled`. */
export function useSeatableTables({ id }: SeatingBooking, enabled: boolean) {
  const queryClient = useQueryClient();
  const options = listSeatableTablesOptions({ path: { id } });
  const { data, error, refetch } = useQuery({
    ...options,
    enabled,
    retry,
    // Long enough for the sheet to open with what "Seat" has just read.
    staleTime: 5_000,
    networkMode: "always",
  });
  return {
    tables: data?.data,
    error,
    readAgain: () => void refetch(),
    /** Reads them now, whatever is known. */
    read: async () =>
      (await queryClient.fetchQuery({ ...options, staleTime: 0, networkMode: "always" })).data,
  };
}

/**
 * Who can be given the bill of a table that has no waiter. `GET /staff` is
 * for who manages the staff. When front desk gets a read of its own, it goes
 * here, and the question works for them too.
 */
export function useServingWaiters() {
  const { data, error, refetch } = useQuery({ ...listStaffOptions(), retry });
  const staff = data?.data;
  return {
    waiters: useMemo(() => staff && activeWaiters(staff), [staff]),
    failed: !staff && error !== null,
    readAgain: () => void refetch(),
  };
}

/** Seats a booking, which opens the table's bill (EPIC-05/D8). A retry never opens a second one. */
export function useSeating(
  { id, guestName }: SeatingBooking,
  {
    onOutcome,
    onSeated,
  }: { onOutcome: (outcome: QueueOutcome) => void; onSeated: (seated: Reservation) => void },
) {
  return useSheetAction<SeatReservation, Reservation>({
    name: guestName,
    send: (body, headers) =>
      sendStep(seatReservation({ path: { id }, body, headers, throwOnError: true })),
    doneText: (_, { table }) => `${guestName} is seated at ${table?.label}.`,
    refusalOf: (error) => ({ message: seatingProblem(error, guestName).message, fields: {} }),
    queryKey: EVERYTHING,
    onOutcome,
    onDone: onSeated,
    networkMode: "always",
  });
}
