"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  listFeatureFlagsOptions,
  listFeatureFlagsQueryKey,
  listRolesOptions,
  listStaffOptions,
  updateFeatureFlagMutation,
  type FeatureFlag,
} from "@waldo/api-client";
import { SYSTEM_ROLES } from "@waldo/capabilities";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { reloadFeatureFlags } from "@/shared/feature-flags.client";
import {
  formFromFlag,
  formProblem,
  saveErrorMessage,
  updateFromForm,
  type FlagForm,
  type SubjectNames,
} from "../view-models/feature-flags";

const SYSTEM_ROLE_NAMES = Object.entries(SYSTEM_ROLES).map(([id, { name }]) => ({ id, name }));

/**
 * Every declared flag with its stored settings, and the roles and people a
 * target can name. Roles come from `GET /api/v1/roles`, custom ones
 * included; without `staff.role.manage` the picker offers the system roles,
 * and a stored target for another role shows its key.
 */
export function useFeatureFlags() {
  const flags = useQuery(listFeatureFlagsOptions());
  const staff = useQuery(listStaffOptions());
  const roles = useQuery({ ...listRolesOptions(), retry: false });
  const names: SubjectNames = {
    roles: roles.data?.data.map(({ key, name }) => ({ id: key, name })) ?? SYSTEM_ROLE_NAMES,
    users: (staff.data?.data ?? []).map(({ id, name }) => ({ id, name })),
  };
  return { flags: flags.data?.data, error: flags.error, names };
}

/**
 * The editor for one flag. Saving replaces the flag's settings and targets
 * (`PUT /api/v1/feature-flags/{key}`, with the version check); then the list
 * is read again, this browser's flags are reloaded and the server's screens
 * redrawn, so the navigation follows at once.
 */
export function useFlagEditor(flag: FeatureFlag) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<FlagForm>(() => formFromFlag(flag));
  const [problem, setProblem] = useState<string | null>(null);

  const save = useMutation({
    ...updateFeatureFlagMutation(),
    onSuccess: async ({ data }) => {
      // The stored flag, with its new version, is what the next save checks against.
      setForm(formFromFlag(data));
      await queryClient.invalidateQueries({ queryKey: listFeatureFlagsQueryKey() });
      await reloadFeatureFlags();
      router.refresh();
    },
  });

  const update = (change: Partial<FlagForm>) => {
    setForm((current) => ({ ...current, ...change }));
    setProblem(null);
    save.reset();
  };

  const submit = () => {
    const found = formProblem(form);
    setProblem(found);
    if (found) return;
    save.mutate({ path: { key: flag.key }, body: updateFromForm(form) });
  };

  const error = problem ?? (save.error ? saveErrorMessage(save.error) : null);
  return { form, update, submit, saving: save.isPending, saved: save.isSuccess, error };
}
