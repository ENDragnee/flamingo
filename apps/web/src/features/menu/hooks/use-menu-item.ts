"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  createMenuItemMutation,
  deleteMenuItemMutation,
  listMenuItemsOptions,
  replaceMenuServesMutation,
  setMenuItemHiddenMutation,
  setMenuItemSoldOutMutation,
  updateMenuItemMutation,
  type MenuItem,
  type MenuItemDetails,
  type MenuServeInput,
} from "@/shared/pending-api/menu";
import { refusalOf } from "../view-models/item-form";

/** After any write the list is read again. */
function useRefetchItems() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: listMenuItemsOptions().queryKey });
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

/** The writes on one item. Each keeps its own refusal, shown beside its own form. */
export function useItemActions(item: MenuItem) {
  const onSuccess = useRefetchItems();
  const path = { id: item.id };
  const { version } = item;

  const details = useMutation({ ...updateMenuItemMutation(), onSuccess });
  const serves = useMutation({ ...replaceMenuServesMutation(), onSuccess });
  const soldOut = useMutation({ ...setMenuItemSoldOutMutation(), onSuccess });
  const hidden = useMutation({ ...setMenuItemHiddenMutation(), onSuccess });
  const remove = useMutation({ ...deleteMenuItemMutation(), onSuccess });

  const state = (mutation: typeof details | typeof serves) => ({
    clear: mutation.reset,
    pending: mutation.isPending,
    done: mutation.isSuccess,
    refusal: mutation.error ? refusalOf(mutation.error) : null,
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
      save: (body: MenuItemDetails) => details.mutate({ path, body: { ...body, version } }),
    },
    serves: {
      ...state(serves),
      save: (body: MenuServeInput[]) => serves.mutate({ path, body: { serves: body, version } }),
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
      deleteRefused: remove.isError,
    },
  };
}
