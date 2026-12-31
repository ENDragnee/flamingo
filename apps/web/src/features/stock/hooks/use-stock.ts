"use client";

import { useQuery } from "@tanstack/react-query";
import { listStockItemsOptions, listStockItemsQueryKey } from "@waldo/api-client";
import { isRefused } from "../view-models/stock";

/** The query for the archived items, which are a list of their own. */
export const ARCHIVED = { query: { archived: "true" } } as const;

/** One item's own query. Like its history's, it is read again whenever the lists are. */
export const stockItemKey = (id: string) => [...listStockItemsQueryKey(), "item", id];

/**
 * The stock of every station the person may see, in the API's order
 * (EPIC-09/D14). A failed refetch keeps the list that was loaded, unless it
 * was refused: then the amounts are no longer theirs to see.
 */
export function useStock() {
  const { data, error } = useQuery(listStockItemsOptions());
  const refused = isRefused(error);
  return { stock: refused ? undefined : data?.data, error: data && !refused ? null : error };
}

/** The archived items of every station the person may see. */
export function useArchivedStock() {
  const { data, error } = useQuery(listStockItemsOptions(ARCHIVED));
  return { items: data?.data.items, error: data ? null : error };
}
