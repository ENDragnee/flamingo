"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getInnSettingsOptions,
  getInnSettingsQueryKey,
  updateInnSettingsMutation,
  type UpdateInnSettings,
} from "@waldo/api-client";
import { isGone } from "@/shared/api-refusal";
import { timesRefusalOf } from "../view-models/times";

export function useInnTimes() {
  // No signal says that they changed (EPIC-06/D23), so they are read each time the screen opens.
  const { data, error } = useQuery({ ...getInnSettingsOptions(), staleTime: 0 });
  return { settings: data?.data, error: data ? null : error };
}

/** Saves both times with the version they were read at (DEC-0020). */
export function useSaveTimes() {
  const queryClient = useQueryClient();
  const readAgain = () => queryClient.invalidateQueries({ queryKey: getInnSettingsQueryKey() });
  const save = useMutation({
    ...updateInnSettingsMutation(),
    onSuccess: readAgain,
    onError: async (error) => {
      if (isGone(error)) await readAgain();
    },
  });
  return {
    /** `onSettled` runs once the form should show what is saved: it was, or someone else's was. */
    save: (body: UpdateInnSettings, onSettled: () => void) =>
      save.mutate(
        { body },
        {
          onSuccess: onSettled,
          onError: (error) => {
            if (isGone(error)) onSettled();
          },
        },
      ),
    clear: save.reset,
    pending: save.isPending,
    done: save.isSuccess,
    refusal: save.error ? timesRefusalOf(save.error) : null,
  };
}
