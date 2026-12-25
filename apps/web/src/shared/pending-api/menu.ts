import { queryOptions } from "@tanstack/react-query";
import { pendingRequest } from "./request";

/**
 * Stands in for the generated menu client until FEATURE-0201 (task 1.4) adds
 * the contract. The routes are EPIC-02/D1's and the fields the database's
 * (ARCH-009 §3.2); the names follow the generated client's, so replacing this
 * file should change little more than the import. Prices are whole santim.
 */
export type Station = "bar" | "kitchen";

export interface MenuCategory {
  id: string;
  name: string;
  /** The top-level category it sits inside, if any (one level, EPIC-02/D3). */
  parentId: string | null;
  sortOrder: number;
  version: number;
}

export interface MenuServe {
  id: string;
  name: string;
  /** santim */
  price: number;
  sortOrder: number;
  version: number;
}

export interface MenuItem {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  station: Station;
  tags: string[];
  sortOrder: number;
  /** `manual` when staff marked it, `out_of_stock` when stock ran out. */
  soldOutReason: "manual" | "out_of_stock" | null;
  /** When it was hidden from every menu; admin still sees it. */
  hiddenAt: string | null;
  /** Live serves only, at least one. */
  serves: MenuServe[];
  version: number;
}

export const listMenuCategoriesOptions = () =>
  queryOptions({
    queryKey: ["listMenuCategories"],
    queryFn: ({ signal }) =>
      pendingRequest<{ data: MenuCategory[] }>("/menu/categories", { signal }),
  });

/** Every item, hidden ones included: the admin list. */
export const listMenuItemsOptions = () =>
  queryOptions({
    queryKey: ["listMenuItems"],
    queryFn: ({ signal }) => pendingRequest<{ data: MenuItem[] }>("/menu/items", { signal }),
  });

export interface CreateMenuCategory {
  name: string;
  /** A top-level category to go inside, or `null` for the top level (EPIC-02/D3). */
  parentId: string | null;
}
export type UpdateMenuCategory = CreateMenuCategory & { version: number };
/** Every category with this parent, in the new order. The last order wins. */
export interface ReorderMenuCategories {
  parentId: string | null;
  ids: string[];
}

/** A serve as the forms send it. Without an `id` it is a new one. */
export interface MenuServeInput {
  id?: string;
  name: string;
  /** santim, greater than zero */
  price: number;
}

export interface MenuItemDetails {
  name: string;
  categoryId: string;
  description: string | null;
  station: Station;
  tags: string[];
}

export type CreateMenuItem = MenuItemDetails & { serves: MenuServeInput[] };
/** `version` is the item's as loaded: a change made since is not overwritten (DEC-0020). */
export type UpdateMenuItem = MenuItemDetails & { version: number };
/** Every live serve in order; one left out is retired (EPIC-02/D2). */
export interface ReplaceMenuServes {
  serves: MenuServeInput[];
  version: number;
}

interface IdPath {
  path: { id: string };
}
type ItemResponse = { data: MenuItem };

const write = <T>(method: string, path: string, body?: unknown) =>
  pendingRequest<T>(path, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });

export const createMenuItemMutation = () => ({
  mutationFn: ({ body }: { body: CreateMenuItem }) =>
    write<ItemResponse>("POST", "/menu/items", body),
});

export const updateMenuItemMutation = () => ({
  mutationFn: ({ path, body }: IdPath & { body: UpdateMenuItem }) =>
    write<ItemResponse>("PATCH", `/menu/items/${path.id}`, body),
});

export const replaceMenuServesMutation = () => ({
  mutationFn: ({ path, body }: IdPath & { body: ReplaceMenuServes }) =>
    write<ItemResponse>("PUT", `/menu/items/${path.id}/serves`, body),
});

export const setMenuItemSoldOutMutation = () => ({
  mutationFn: ({ path, body }: IdPath & { body: { soldOut: boolean } }) =>
    write<ItemResponse>("PUT", `/menu/items/${path.id}/sold-out`, body),
});

export const setMenuItemHiddenMutation = () => ({
  mutationFn: ({ path, body }: IdPath & { body: { hidden: boolean } }) =>
    write<ItemResponse>("PUT", `/menu/items/${path.id}/hide`, body),
});

/** Refused (`conflict`) when the item was ever on a bill: hide it instead (EPIC-02/D4). */
export const deleteMenuItemMutation = () => ({
  mutationFn: ({ path }: IdPath) => write<unknown>("DELETE", `/menu/items/${path.id}`),
});

type CategoryResponse = { data: MenuCategory };

export const createMenuCategoryMutation = () => ({
  mutationFn: ({ body }: { body: CreateMenuCategory }) =>
    write<CategoryResponse>("POST", "/menu/categories", body),
});

/** Renames a category, or moves it in or out of another. */
export const updateMenuCategoryMutation = () => ({
  mutationFn: ({ path, body }: IdPath & { body: UpdateMenuCategory }) =>
    write<CategoryResponse>("PATCH", `/menu/categories/${path.id}`, body),
});

export const reorderMenuCategoriesMutation = () => ({
  mutationFn: ({ body }: { body: ReorderMenuCategories }) =>
    write<{ data: MenuCategory[] }>("PUT", "/menu/categories/order", body),
});
