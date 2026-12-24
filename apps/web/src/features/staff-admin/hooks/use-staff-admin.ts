"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createStaffMutation,
  deactivateStaffMutation,
  listRolesOptions,
  listRolesQueryKey,
  listStaffOptions,
  listStaffQueryKey,
  reactivateStaffMutation,
  resetStaffPasswordMutation,
  updateStaffMutation,
  type StaffMember,
} from "@waldo/api-client";
import { refusalOf, roleOptions, sortStaff } from "../view-models/staff-admin";

/**
 * The staff list (`GET /api/v1/staff`) and the roles a staff member can be
 * given (`GET /api/v1/roles`).
 */
export function useStaffAdmin() {
  const staff = useQuery(listStaffOptions());
  // The role list needs `staff.role.manage`; without it the picker falls back (`roleOptions`).
  const roles = useQuery({ ...listRolesOptions(), retry: false });
  const members = staff.data?.data;
  return {
    staff: members ? sortStaff(members) : undefined,
    error: staff.error,
    roles: roleOptions(roles.data?.data, members ?? []),
  };
}

/** After any write: the list and the roles' staff counts are read again. */
function useRefetchStaff() {
  const queryClient = useQueryClient();
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: listStaffQueryKey() }),
      queryClient.invalidateQueries({ queryKey: listRolesQueryKey() }),
    ]);
  };
}

/** Adds a staff account with a temporary password (`POST /api/v1/staff`). */
export function useAddStaff() {
  const refetch = useRefetchStaff();
  const add = useMutation({ ...createStaffMutation(), onSuccess: refetch });
  return {
    add: add.mutate,
    reset: add.reset,
    adding: add.isPending,
    added: add.data?.data,
    refusal: add.error ? refusalOf(add.error) : null,
  };
}

/**
 * The writes on one account: edit (with the version it loaded), deactivate,
 * reactivate and password reset. Each keeps its own refusal, shown beside its
 * own form.
 */
export function useStaffActions(member: StaffMember) {
  const refetch = useRefetchStaff();
  const path = { id: member.id };

  const edit = useMutation({ ...updateStaffMutation(), onSuccess: refetch });
  const deactivate = useMutation({ ...deactivateStaffMutation(), onSuccess: refetch });
  const reactivate = useMutation({ ...reactivateStaffMutation(), onSuccess: refetch });
  const resetPassword = useMutation({ ...resetStaffPasswordMutation(), onSuccess: refetch });

  return {
    edit: {
      run: (name: string, role: string) =>
        edit.mutate({ path, body: { name, role, version: member.version } }),
      clear: edit.reset,
      pending: edit.isPending,
      done: edit.isSuccess,
      refusal: edit.error ? refusalOf(edit.error) : null,
    },
    access: {
      run: () => (member.status === "active" ? deactivate : reactivate).mutate({ path }),
      clear: () => {
        deactivate.reset();
        reactivate.reset();
      },
      pending: deactivate.isPending || reactivate.isPending,
      refusal: deactivate.error
        ? refusalOf(deactivate.error)
        : reactivate.error
          ? refusalOf(reactivate.error)
          : null,
    },
    resetPassword: {
      run: (temporaryPassword: string) =>
        resetPassword.mutate({ path, body: { temporaryPassword } }),
      clear: resetPassword.reset,
      pending: resetPassword.isPending,
      done: resetPassword.isSuccess,
      refusal: resetPassword.error ? refusalOf(resetPassword.error) : null,
    },
  };
}
