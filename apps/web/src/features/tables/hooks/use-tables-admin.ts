"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  assignWaiter,
  createSectionMutation,
  createTableMutation,
  listSectionsOptions,
  listSectionsQueryKey,
  listStaffOptions,
  listTablesOptions,
  listTablesQueryKey,
  removeSectionMutation,
  removeTableMutation,
  reorderSectionsMutation,
  shareTablesEvenlyMutation,
  updateSectionMutation,
  updateTableMutation,
  type CreateDiningTable,
  type DiningTable,
  type Section,
  type UpdateDiningTable,
} from "@waldo/api-client";
import { activeWaiters } from "@/shared/waiters";
import {
  sectionOrderRefusalOf,
  sectionRefusalOf,
  tableRefusalOf,
} from "../view-models/tables-admin";

/** The live sections and tables. `venue` is undefined until both are loaded. */
export function useVenue() {
  const sections = useQuery(listSectionsOptions());
  const tables = useQuery(listTablesOptions());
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
  const staff = useQuery(listStaffOptions());
  return { waiters: staff.data && activeWaiters(staff.data.data), error: staff.error };
}

/** After any write both lists are read again. */
function useRefetchVenue() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: listSectionsQueryKey() }),
      queryClient.invalidateQueries({ queryKey: listTablesQueryKey() }),
    ]);
}

export function useAddTable() {
  const add = useMutation({ ...createTableMutation(), onSuccess: useRefetchVenue() });
  return {
    add: (body: CreateDiningTable, onAdded: () => void) =>
      add.mutate({ body }, { onSuccess: onAdded }),
    clear: add.reset,
    pending: add.isPending,
    added: add.data?.data,
    refusal: add.error ? tableRefusalOf(add.error) : null,
  };
}

/** The writes on one table, each with its own refusal. */
export function useTableActions({ id }: DiningTable) {
  const onSuccess = useRefetchVenue();
  const edit = useMutation({ ...updateTableMutation(), onSuccess });
  const remove = useMutation({ ...removeTableMutation(), onSuccess });
  const path = { id };
  return {
    edit: {
      /** `version` is the table's when the edit began (DEC-0020). */
      save: (body: UpdateDiningTable, onSaved: () => void) =>
        edit.mutate({ path, body }, { onSuccess: onSaved }),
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
export function useAssignWaiter({ id, waiter }: DiningTable) {
  const queryClient = useQueryClient();
  const assign = useMutation({
    scope: { id: `table-waiter-${id}` },
    mutationFn: (waiterId: string | null) => {
      const tables = queryClient.getQueryData(listTablesOptions().queryKey)?.data;
      const version = tables?.find((table) => table.id === id)?.version ?? 0;
      return assignWaiter({ path: { id }, body: { waiterId, version } });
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
  const share = useMutation({ ...shareTablesEvenlyMutation(), onSuccess: useRefetchVenue() });
  return {
    share: () => share.mutate({}),
    pending: share.isPending,
    done: share.isSuccess,
    refusal: share.error ? tableRefusalOf(share.error) : null,
  };
}

export function useAddSection() {
  const add = useMutation({ ...createSectionMutation(), onSuccess: useRefetchVenue() });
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
  const reorder = useMutation({ ...reorderSectionsMutation(), onSuccess: useRefetchVenue() });
  return {
    reorder: (ids: string[]) => reorder.mutate({ body: { ids } }),
    /** The order being saved, to show before the server answers. */
    saving: reorder.isPending ? reorder.variables.body.ids : undefined,
    refusal: reorder.error ? sectionOrderRefusalOf(reorder.error) : null,
  };
}

/** Rename and remove, for one section. */
export function useSectionActions({ id, version }: Section) {
  const onSuccess = useRefetchVenue();
  const rename = useMutation({ ...updateSectionMutation(), onSuccess });
  const remove = useMutation({ ...removeSectionMutation(), onSuccess });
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
