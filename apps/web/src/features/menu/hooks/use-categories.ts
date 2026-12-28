"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  createMenuCategoryMutation,
  listMenuCategoriesQueryKey,
  reorderMenuCategoriesMutation,
  updateMenuCategoryMutation,
  type CreateMenuCategory,
  type MenuCategory,
  type UpdateMenuCategory,
} from "@waldo/api-client";
import { categoryOrderRefusalOf, categoryRefusalOf } from "../view-models/categories";

/** After any write the categories are read again; the item list follows their order. */
function useRefetchCategories() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: listMenuCategoriesQueryKey() });
}

export function useAddCategory() {
  const add = useMutation({ ...createMenuCategoryMutation(), onSuccess: useRefetchCategories() });
  return {
    add: (body: CreateMenuCategory, onAdded: () => void) =>
      add.mutate({ body }, { onSuccess: onAdded }),
    clear: add.reset,
    pending: add.isPending,
    added: add.data?.data,
    refusal: add.error ? categoryRefusalOf(add.error) : null,
  };
}

/** Renames a category or changes what it is inside, with the version it loaded. */
export function useEditCategory({ id, version }: MenuCategory) {
  const edit = useMutation({ ...updateMenuCategoryMutation(), onSuccess: useRefetchCategories() });
  return {
    save: (body: Omit<UpdateMenuCategory, "version">, onSaved: () => void) =>
      edit.mutate({ path: { id }, body: { ...body, version } }, { onSuccess: onSaved }),
    clear: edit.reset,
    pending: edit.isPending,
    refusal: edit.error ? categoryRefusalOf(edit.error) : null,
  };
}

export function useReorderCategories() {
  const reorder = useMutation({
    ...reorderMenuCategoriesMutation(),
    onSuccess: useRefetchCategories(),
  });
  return {
    /** `ids` is one whole group of siblings. */
    reorder: (ids: string[]) => reorder.mutate({ body: { ids } }),
    /** The order being saved, to show before the server answers. */
    saving: reorder.isPending ? reorder.variables.body.ids : undefined,
    refusal: reorder.error ? categoryOrderRefusalOf(reorder.error) : null,
  };
}
