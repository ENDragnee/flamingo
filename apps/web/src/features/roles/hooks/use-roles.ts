"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createRoleMutation,
  deleteRoleMutation,
  listRolesOptions,
  listRolesQueryKey,
  listStaffQueryKey,
  updateRoleMutation,
  type Role,
} from "@waldo/api-client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  EMPTY_ROLE_FORM,
  formFromRole,
  grantsFromForm,
  refusalOf,
  roleFormProblem,
  type RoleForm,
} from "../view-models/roles";

/** Every role (`GET /api/v1/roles`): system roles first, then by name. */
export function useRoles() {
  const roles = useQuery(listRolesOptions());
  return { roles: roles.data?.data, error: roles.error };
}

/** After a write: the roles and the staff list (which shows role names) are read again. */
function useRefetchRoles() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: listRolesQueryKey() }),
      queryClient.invalidateQueries({ queryKey: listStaffQueryKey() }),
    ]);
}

/**
 * The editor for one role, or a new one when `role` is `undefined`. Saving
 * sends the name and the grants, with the version loaded (DEC-0020); a new
 * role's key comes from its name and never changes, so the browser moves to
 * its page. The server's part of the page is redrawn, since the signed-in
 * person's own role may be the one changed.
 */
export function useRoleEditor(role: Role | undefined) {
  const router = useRouter();
  const refetch = useRefetchRoles();
  const [form, setForm] = useState<RoleForm>(() => (role ? formFromRole(role) : EMPTY_ROLE_FORM));
  const [problem, setProblem] = useState<string | null>(null);

  const create = useMutation({
    ...createRoleMutation(),
    onSuccess: async ({ data }) => {
      await refetch();
      router.push(`/admin/roles/edit?key=${encodeURIComponent(data.key)}`);
    },
  });
  const update = useMutation({
    ...updateRoleMutation(),
    onSuccess: async ({ data }) => {
      setForm(formFromRole(data));
      await refetch();
      router.refresh();
    },
  });
  const remove = useMutation({
    ...deleteRoleMutation(),
    onSuccess: async () => {
      await refetch();
      router.push("/admin/roles");
    },
  });

  const change = (next: RoleForm) => {
    setForm(next);
    setProblem(null);
    create.reset();
    update.reset();
    remove.reset();
  };

  const save = () => {
    const found = roleFormProblem(form);
    setProblem(found);
    if (found) return;
    const body = { name: form.name.trim(), permissions: grantsFromForm(form) };
    if (!role) create.mutate({ body });
    else update.mutate({ path: { key: role.key }, body: { ...body, version: form.version ?? 0 } });
  };

  const saveError = create.error ?? update.error;
  const refusal = saveError ? refusalOf(saveError) : null;
  return {
    form,
    change,
    save,
    saving: create.isPending || update.isPending,
    saved: update.isSuccess,
    problem: problem ?? refusal?.message ?? null,
    fields: refusal?.fields ?? {},
    remove: () => role && remove.mutate({ path: { key: role.key } }),
    removing: remove.isPending,
    removeRefusal: remove.error ? refusalOf(remove.error).message : null,
  };
}
