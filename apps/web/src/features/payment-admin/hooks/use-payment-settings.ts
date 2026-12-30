"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getPaymentSettingsOptions,
  getPaymentSettingsQueryKey,
  updatePaymentSettingsMutation,
  type UpdatePaymentSettings,
} from "@waldo/api-client";
import { isGone } from "@/shared/api-refusal";
import {
  settingsRefusalOf,
  type PaymentSettings,
  type SettingsUpdate,
} from "../view-models/settings";

export function usePaymentSettings() {
  // No signal says that they changed, so they are read each time the screen opens.
  const { data, error } = useQuery({ ...getPaymentSettingsOptions(), staleTime: 0 });
  const settings: PaymentSettings | undefined = data?.data;
  return { settings, error: data ? null : error };
}

/** Saves the settings with the version they were read at (DEC-0020). */
export function useSaveSettings() {
  const queryClient = useQueryClient();
  const readAgain = () => queryClient.invalidateQueries({ queryKey: getPaymentSettingsQueryKey() });
  const save = useMutation({
    ...updatePaymentSettingsMutation(),
    onSuccess: readAgain,
    onError: async (error) => {
      if (isGone(error)) await readAgain();
    },
  });
  return {
    /** `onSettled` runs once the form should show what is saved: it was saved, or someone else's was. */
    save: (body: SettingsUpdate, onSettled: () => void) =>
      save.mutate(
        // The generated type has no `null` for a provider; the API takes it.
        { body: body as UpdatePaymentSettings },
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
    refusal: save.error ? settingsRefusalOf(save.error, save.variables?.body) : null,
  };
}
