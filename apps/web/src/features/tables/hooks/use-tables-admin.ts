"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  assignVenueTableMutation,
  createVenueSectionMutation,
  createVenueTableMutation,
  deleteVenueSectionMutation,
  deleteVenueTableMutation,
  listVenueSectionsOptions,
  listVenueStaffOptions,
  listVenueTablesOptions,
  reorderVenueSectionsMutation,
  shareVenueTablesMutation,
  updateVenueSectionMutation,
  updateVenueTableMutation,
  type VenueSection,
  type VenueTable,
  type VenueTableDetails,
} from "@/shared/pending-api/venue";
import { activeWaiters, sectionRefusalOf, tableRefusalOf } from "../view-models/tables-admin";

/** The live sections and tables. `venue` is undefined until both are loaded. */
export function useVenue() {
  const sections = useQuery(listVenueSectionsOptions());
  const tables = useQuery(listVenueTablesOptions());
  return {
    venue:
      sections.data && tables.data
        ? { sections: sections.data.data, tables: tables.data.data }
        : undefined,
    error: sections.error ?? tables.error,
  };
}

/** The active waiters. Without them the floor still shows, so they have their own error. */
export function useWaiters() {
  const staff = useQuery(listVenueStaffOptions());
  return { waiters: staff.data && activeWaiters(staff.data.data), error: staff.error };
}

/** After any write both lists are read again. */
function useRefetchVenue() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: listVenueSectionsOptions().queryKey }),
      queryClient.invalidateQueries({ queryKey: listVenueTablesOptions().queryKey }),
    ]);
}

export function useAddTable() {
  const add = useMutation({ ...createVenueTableMutation(), onSuccess: useRefetchVenue() });
  return {
    add: (body: VenueTableDetails, onAdded: () => void) =>
      add.mutate({ body }, { onSuccess: onAdded }),
    clear: add.reset,
    pending: add.isPending,
    added: add.data?.data,
    refusal: add.error ? tableRefusalOf(add.error) : null,
  };
}

/** The writes on one table, each with its own refusal. */
export function useTableActions({ id, version }: VenueTable) {
  const onSuccess = useRefetchVenue();
  const edit = useMutation({ ...updateVenueTableMutation(), onSuccess });
  const remove = useMutation({ ...deleteVenueTableMutation(), onSuccess });
  const path = { id };
  return {
    edit: {
      save: (body: VenueTableDetails) => edit.mutate({ path, body: { ...body, version } }),
      clear: edit.reset,
      pending: edit.isPending,
      done: edit.isSuccess,
      refusal: edit.error ? tableRefusalOf(edit.error) : null,
    },
    remove: {
      run: (onRemoved: () => void) => remove.mutate({ path }, { onSuccess: onRemoved }),
      pending: remove.isPending,
      refusal: remove.error ? tableRefusalOf(remove.error) : null,
    },
  };
}

/**
 * Who serves one table. Quick changes wait for each other (`scope`), and each
 * sends the version the one before it left, so they don't refuse one another.
 */
export function useAssignWaiter({ id, waiter }: VenueTable) {
  const queryClient = useQueryClient();
  const { mutationFn } = assignVenueTableMutation();
  const assign = useMutation({
    scope: { id: `table-waiter-${id}` },
    mutationFn: (waiterId: string | null) => {
      const tables = queryClient.getQueryData(listVenueTablesOptions().queryKey)?.data;
      const version = tables?.find((table) => table.id === id)?.version ?? 0;
      return mutationFn({ path: { id }, body: { waiterId, version } });
    },
    onSuccess: useRefetchVenue(),
  });
  return {
    assign: assign.mutate,
    /** The choice being saved, else the one that is saved. */
    waiterId: assign.isPending ? assign.variables : (waiter?.id ?? null),
    refusal: assign.error ? tableRefusalOf(assign.error) : null,
  };
}

export function useShareTables() {
  const share = useMutation({ ...shareVenueTablesMutation(), onSuccess: useRefetchVenue() });
  return {
    share: () => share.mutate(),
    pending: share.isPending,
    done: share.isSuccess,
    refusal: share.error ? tableRefusalOf(share.error) : null,
  };
}

export function useAddSection() {
  const add = useMutation({ ...createVenueSectionMutation(), onSuccess: useRefetchVenue() });
  return {
    add: (name: string, onAdded: () => void) =>
      add.mutate({ body: { name } }, { onSuccess: onAdded }),
    clear: add.reset,
    pending: add.isPending,
    added: add.data?.data,
    refusal: add.error ? sectionRefusalOf(add.error) : null,
  };
}

export function useReorderSections() {
  const reorder = useMutation({ ...reorderVenueSectionsMutation(), onSuccess: useRefetchVenue() });
  return {
    reorder: (ids: string[]) => reorder.mutate({ body: { ids } }),
    /** The order being saved, to show before the server answers. */
    saving: reorder.isPending ? reorder.variables.body.ids : undefined,
    refusal: reorder.error ? sectionRefusalOf(reorder.error) : null,
  };
}

/** Rename and remove, for one section. */
export function useSectionActions({ id, version }: VenueSection) {
  const onSuccess = useRefetchVenue();
  const rename = useMutation({ ...updateVenueSectionMutation(), onSuccess });
  const remove = useMutation({ ...deleteVenueSectionMutation(), onSuccess });
  const error = rename.error ?? remove.error;
  const clear = () => {
    rename.reset();
    remove.reset();
  };
  return {
    rename: (name: string, onSaved: () => void) => {
      clear();
      rename.mutate({ path: { id }, body: { name, version } }, { onSuccess: onSaved });
    },
    remove: (onRemoved: () => void) => {
      clear();
      remove.mutate({ path: { id } }, { onSuccess: onRemoved });
    },
    clear,
    pending: rename.isPending || remove.isPending,
    refusal: error ? sectionRefusalOf(error) : null,
  };
}
