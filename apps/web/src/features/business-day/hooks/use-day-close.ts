"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  closeDay,
  getClosedDayOptions,
  getClosedDayQueryKey,
  getCurrentDayQueryKey,
  getDayClosePreviewOptions,
  getDayClosePreviewQueryKey,
  type CloseDay,
  type ClosedDay,
  type GetClosedDayResponse,
  type GetCurrentDayResponse,
} from "@waldo/api-client";
import { useCallback, useRef } from "react";
import { isUnanswered } from "@/shared/api-refusal";
import { useQueueAction } from "@/shared/queue-action.client";
import { closeDayRefusalOf } from "../view-models/day-close";

/** What closing this day would record; `undefined` until it is known. */
export function useDayClosePreview(dayId: string, enabled: boolean) {
  const { data, error } = useQuery({
    ...getDayClosePreviewOptions(),
    enabled,
    // The cash is counted against it, so it is read each time the close opens.
    staleTime: 0,
  });
  // What is cached may be the day before's.
  const preview = data?.data.day.id === dayId ? data.data : undefined;
  return { preview, error: preview ? null : error };
}

/** A close as it is sent. The day is part of what a retry's key belongs to. */
interface SentClose {
  dayId: string;
  body: CloseDay;
}

/**
 * Closes the day (EPIC-04/D7). It belongs above the sheet: a close that got no
 * answer keeps its `Idempotency-Key` when the sheet is closed and opened again.
 */
export function useCloseDay(onClosed: (closed: ClosedDay) => void) {
  const queryClient = useQueryClient();
  // Taps come faster than React draws the button as pending.
  const sending = useRef(false);
  const {
    act,
    clear: reset,
    pending,
    error,
  } = useQueueAction<SentClose, ClosedDay>({
    name: "Not closed",
    send: async ({ body }, headers) => {
      try {
        return (await closeDay({ body, headers })).data.data;
      } catch (refused) {
        // A bill opened, or a payment changed the expected cash.
        void queryClient.invalidateQueries({ queryKey: getDayClosePreviewQueryKey() });
        throw refused;
      }
    },
    doneText: () => "The day is closed.",
    refusalOf: closeDayRefusalOf,
    queryKey: getCurrentDayQueryKey(),
    // The closed day's own screen and the sheet say what became of it.
    onOutcome: () => {},
    onDone: (closed) => {
      queryClient.setQueryData<GetClosedDayResponse>(
        getClosedDayQueryKey({ path: { id: closed.day.id } }),
        { data: closed },
      );
      queryClient.setQueryData<GetCurrentDayResponse>(getCurrentDayQueryKey(), { data: null });
      onClosed(closed);
    },
  });

  const clear = useCallback(() => {
    sending.current = false;
    reset();
  }, [reset]);
  const close = (sent: SentClose) => {
    if (sending.current) return;
    sending.current = true;
    act(sent, { onSettled: () => (sending.current = false) });
  };
  return {
    close,
    clear,
    pending: pending !== null,
    refusal: error ? closeDayRefusalOf(error) : null,
  };
}

/** A closed day's record, which never changes; `undefined` until it is known. */
export function useClosedDay(id: string) {
  const { data, error } = useQuery({
    ...getClosedDayOptions({ path: { id } }),
    staleTime: Infinity,
    // An answer such as "No such closed day" stays the same.
    retry: (failures, failure) => isUnanswered(failure) && failures < 3,
  });
  return { closed: data?.data, error: data ? null : error };
}
