"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  getOrderableMenuQueryKey,
  setMenuItemSoldOut,
  type OrderableItem,
} from "@waldo/api-client";
import { soldOutRefusalOf } from "../view-models/sold-out";

/** Marks an item sold out, or available again when it is sold out now. */
export function useSoldOut() {
  const queryClient = useQueryClient();
  const mark = useMutation({
    mutationFn: ({ id, soldOut }: OrderableItem) =>
      setMenuItemSoldOut({ path: { id }, body: { soldOut: !soldOut } }),
    // Also after a refusal, which can mean the list was out of date. The item
    // stays pending until the list is read, so a second tap can't undo the first.
    onSettled: () => queryClient.invalidateQueries({ queryKey: getOrderableMenuQueryKey() }),
  });
  return {
    toggle: mark.mutate,
    pending: mark.isPending,
    /** The item last marked, as it was before. */
    item: mark.variables,
    done: mark.isSuccess,
    refusal: mark.error ? soldOutRefusalOf(mark.error) : null,
  };
}
