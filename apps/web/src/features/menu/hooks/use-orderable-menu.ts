"use client";

import { useQuery } from "@tanstack/react-query";
import { getOrderableMenuOptions } from "@waldo/api-client";

/**
 * What can be ordered now (EPIC-02/D5). A failed refetch keeps the menu that
 * was loaded: the server refuses a sold-out item when the round is sent.
 */
export function useOrderableMenu() {
  const { data, error } = useQuery(getOrderableMenuOptions());
  return { menu: data?.data, error: data ? null : error };
}
