"use client";

import { useQuery } from "@tanstack/react-query";
import {
  createReservation,
  getLoungeSettingsOptions,
  getTableBoardOptions,
  listReservationsQueryKey,
  updateReservation,
  type CreateReservation,
  type Reservation,
  type UpdateReservation,
} from "@waldo/api-client";
import { useMemo } from "react";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { sendStep } from "@/shared/send-step";
import { useSheetAction } from "@/shared/sheet-action.client";
import type { VenueClock } from "@/shared/venue-clock";
import {
  bookedText,
  changedText,
  placesOf,
  reservationRefusalOf,
  type PlaceSection,
} from "../view-models/reservation-form";

/** The sections and tables to choose from. */
export interface Places {
  /** `undefined` until they are read. */
  sections: readonly PlaceSection[] | undefined;
  failed: boolean;
}

/**
 * Every section and table, from the table board: `null` for someone who may
 * not read it (`CurrentStaff.seesTables`).
 */
export function usePlaces(seesTables: boolean): Places | null {
  const { data, error } = useQuery({
    ...getTableBoardOptions(),
    enabled: seesTables,
    staleTime: 0,
  });
  const board = data?.data;
  const sections = useMemo(() => board && placesOf(board), [board]);
  return seesTables ? { sections, failed: !board && error !== null } : null;
}

/**
 * The venue's default length, for everyone who may book (EPIC-05/D4), read
 * when the form opens. `null` until it is known: the API then uses its own.
 */
export function useDefaultMinutes(): number | null {
  const { data } = useQuery({ ...getLoungeSettingsOptions(), staleTime: 0 });
  return data?.data.reservationDefaultMinutes ?? null;
}

/** Books a guest (EPIC-05/D3). A refusal is `error`, for the form to say with what was typed. */
export function useNewReservation(clock: VenueClock, onOutcome: (outcome: QueueOutcome) => void) {
  return useSheetAction<CreateReservation, Reservation>({
    name: "",
    send: (body, headers) => sendStep(createReservation({ body, headers, throwOnError: true })),
    doneText: (_, saved) => bookedText(saved, clock),
    refusalOf: reservationRefusalOf,
    queryKey: listReservationsQueryKey(),
    onOutcome,
    networkMode: "always",
  });
}

/**
 * Changes a booking, guarded by its version: the route takes no
 * `Idempotency-Key` (EPIC-05/D7, D13). `onStale` is for when it was changed
 * since; the list is then read again.
 */
export function useChangeReservation(
  id: string,
  clock: VenueClock,
  { onDone, onStale }: { onDone: (text: string) => void; onStale: () => void },
) {
  return useSheetAction<UpdateReservation, Reservation>({
    name: "",
    send: async (body) =>
      (await updateReservation({ path: { id }, body, throwOnError: true })).data.data,
    doneText: (_, saved) => changedText(saved, clock),
    refusalOf: reservationRefusalOf,
    // Every view: another day is in another one.
    queryKey: listReservationsQueryKey(),
    onOutcome: ({ done }) => (done === null ? onStale() : onDone(done)),
    networkMode: "always",
  });
}
