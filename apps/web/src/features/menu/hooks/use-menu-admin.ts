"use client";

import { useQuery } from "@tanstack/react-query";
import { listMenuCategoriesOptions, listMenuItemsOptions } from "@/shared/pending-api/menu";

/** Every category and item, hidden items included. `menu` is undefined until both are loaded. */
export function useMenuAdmin() {
  const categories = useQuery(listMenuCategoriesOptions());
  const items = useQuery(listMenuItemsOptions());
  return {
    menu:
      categories.data && items.data
        ? { categories: categories.data.data, items: items.data.data }
        : undefined,
    error: categories.error ?? items.error,
  };
}
