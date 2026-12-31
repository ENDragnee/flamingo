"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  addMenuServe,
  createMenuItemMutation,
  deleteMenuItemMutation,
  listMenuItemsQueryKey,
  listRecipesQueryKey,
  reorderMenuServes,
  retireMenuServe,
  setMenuItemHiddenMutation,
  setMenuItemSoldOutMutation,
  updateMenuItemMutation,
  updateMenuServe,
  type MenuItem,
  type UpdateMenuItem,
} from "@waldo/api-client";
import { offersHide, refusalOf, type ServeInput } from "../view-models/item-form";
import {
  saveServes,
  ServesNotSaved,
  servesRefusalOf,
  type ServeApi,
} from "../view-models/save-serves";
import type { ServeVersions } from "../view-models/serve-versions";

/** After any write the list is read again. */
function useRefetchItems() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: listMenuItemsQueryKey() });
}

/** Adds an item with its serves. */
export function useAddItem() {
  const add = useMutation({ ...createMenuItemMutation(), onSuccess: useRefetchItems() });
  return {
    add: add.mutate,
    clear: add.reset,
    pending: add.isPending,
    added: add.data?.data,
    refusal: add.error ? refusalOf(add.error) : null,
  };
}

/** The calls that change one item's serves, for `saveServes`, at the versions its own saves made. */
function servesApi(id: string, versions: ServeVersions) {
  const path = { id };
  const saved = async (call: Promise<{ data: { data: MenuItem } }>) => (await call).data.data;
  return {
    add: (body) => saved(addMenuServe({ path, body })),
    update: async (serveId, body) => {
      const version = versions.latest(serveId, body.version);
      const item = await saved(
        updateMenuServe({ path: { id, serveId }, body: { ...body, version } }),
      );
      const now = item.serves.find((serve) => serve.id === serveId);
      if (now) versions.moved(serveId, version, now.version);
      return item;
    },
    retire: (serveId) => saved(retireMenuServe({ path: { id, serveId } })),
    reorder: (ids) => saved(reorderMenuServes({ path, body: { ids } })),
  } satisfies ServeApi;
}

/** The writes on one item. Each keeps its own refusal, shown beside its own form. */
export function useItemActions({ id }: MenuItem, versions: ServeVersions) {
  const queryClient = useQueryClient();
  const onSuccess = useRefetchItems();
  const path = { id };

  const details = useMutation({ ...updateMenuItemMutation(), onSuccess });
  const serves = useMutation({
    mutationFn: ({ loaded, wanted }: { loaded: MenuItem; wanted: ServeInput[] }) =>
      saveServes(servesApi(id, versions), loaded, wanted),
    // Also after a refusal: some of the calls may have been saved. The recipes
    // are listed by serve; with none on the screen, none are read.
    onSettled: () => {
      void queryClient.invalidateQueries({
        queryKey: listRecipesQueryKey({ query: { itemId: id } }),
      });
      return onSuccess();
    },
  });
  const soldOut = useMutation({ ...setMenuItemSoldOutMutation(), onSuccess });
  const hidden = useMutation({ ...setMenuItemHiddenMutation(), onSuccess });
  const remove = useMutation({ ...deleteMenuItemMutation(), onSuccess });

  const state = (mutation: typeof details | typeof serves) => ({
    clear: mutation.reset,
    pending: mutation.isPending,
    done: mutation.isSuccess,
  });
  const listingError = soldOut.error ?? hidden.error ?? remove.error;
  const clearListing = () => {
    soldOut.reset();
    hidden.reset();
    remove.reset();
  };

  return {
    details: {
      ...state(details),
      refusal: details.error ? refusalOf(details.error) : null,
      /** `version` is the item's when the edit began (DEC-0020). */
      save: (body: UpdateMenuItem, onSaved: () => void) =>
        details.mutate({ path, body }, { onSuccess: onSaved }),
    },
    serves: {
      ...state(serves),
      refusal: serves.error ? servesRefusalOf(serves.error) : null,
      /** `loaded` is the item when the edit began; `onSaved` runs when all or some was saved. */
      save: (loaded: MenuItem, wanted: ServeInput[], onSaved: () => void) =>
        serves.mutate(
          { loaded, wanted },
          {
            onSuccess: onSaved,
            onError: (error) => {
              if (error instanceof ServesNotSaved && error.partly) onSaved();
            },
          },
        ),
    },
    listing: {
      clear: clearListing,
      setSoldOut: (next: boolean) => {
        clearListing();
        soldOut.mutate({ path, body: { soldOut: next } });
      },
      setHidden: (next: boolean) => {
        clearListing();
        hidden.mutate({ path, body: { hidden: next } });
      },
      remove: (onDeleted: () => void) => {
        clearListing();
        remove.mutate({ path }, { onSuccess: onDeleted });
      },
      pending: soldOut.isPending || hidden.isPending || remove.isPending,
      refusal: listingError ? refusalOf(listingError) : null,
      /** It was sold before, so it can only be hidden. */
      onlyHide: offersHide(remove.error),
    },
  };
}
