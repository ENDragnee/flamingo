"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getCurrentDayOptions,
  getCurrentDayQueryKey,
  openDayMutation,
  type OpenDay,
} from "@waldo/api-client";
import { openDayRefusalOf } from "../view-models/business-day";

/** The open day: `null` before it is opened, `undefined` until it is known. */
export function useBusinessDay() {
  const { data, error } = useQuery(getCurrentDayOptions());
  return { day: data?.data, error: data ? null : error };
}

export function useOpenDay() {
  const queryClient = useQueryClient();
  const open = useMutation({
    ...openDayMutation(),
    // Also after a refusal: someone else may have opened the day.
    onSettled: () => queryClient.invalidateQueries({ queryKey: getCurrentDayQueryKey() }),
  });
  return {
    open: (body: OpenDay) => open.mutate({ body }),
    clear: open.reset,
    pending: open.isPending,
    refusal: open.error ? openDayRefusalOf(open.error) : null,
  };
}
