"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ApiError,
  listMenuItemsQueryKey,
  listRecipesOptions,
  listRecipesQueryKey,
  listStockItemsOptions,
  setRecipe,
  type ListRecipesResponse,
  type RecipeList,
  type SetRecipe,
  type Station,
} from "@waldo/api-client";
import { useState } from "react";
import { isUnanswered } from "@/shared/api-refusal";
import { useQueueAction } from "@/shared/queue-action.client";
import { refusalOf } from "../view-models/item-form";
import type { ServeVersions } from "../view-models/serve-versions";

// "Not allowed" stays the same however often it is asked.
const retry = (failures: number, error: unknown) => isUnanswered(error) && failures < 3;

/** The recipe of one of a menu item's live serves; the item's serves share the read (EPIC-09/D9). */
export function useRecipe(itemId: string, serveId: string) {
  const { data, error } = useQuery({ ...listRecipesOptions({ query: { itemId } }), retry });
  return {
    recipe: data?.data.serves.find((serve) => serve.serveId === serveId),
    failed: !data && error !== null,
  };
}

/** The live stock items a recipe of this station can use. */
export function useStockChoices(station: Station) {
  const { data, error } = useQuery({ ...listStockItemsOptions({ query: { station } }), retry });
  return {
    items: data?.data.items,
    error: data ? null : error,
    /** They may set recipes, but not see this station's stock (`stock.item.view`). */
    notAllowed: !data && error instanceof ApiError && error.status === 403,
  };
}

/** Saves one serve's whole recipe, with an `Idempotency-Key`. `onSaved` runs once it is saved. */
export function useSaveRecipe(
  itemId: string,
  serveId: string,
  versions: ServeVersions,
  onSaved: () => void,
) {
  const queryClient = useQueryClient();
  const [done, setDone] = useState(false);
  const queryKey = listRecipesQueryKey({ query: { itemId } });
  const { act, clear, pending, error } = useQueueAction<SetRecipe, RecipeList>({
    name: "Recipe",
    send: async (body, headers) => {
      const saved = (await setRecipe({ path: { serveId }, body, headers })).data.data;
      const now = saved.serves.find((serve) => serve.serveId === serveId);
      if (now) versions.moved(serveId, body.version, now.version);
      return saved;
    },
    doneText: () => "",
    refusalOf,
    queryKey,
    onOutcome: (outcome) => setDone(outcome.done !== null),
    onDone: (saved) => {
      queryClient.setQueryData<ListRecipesResponse>(queryKey, { data: saved });
      // The serve's version moved, and the item may be out of stock now, or back.
      void queryClient.invalidateQueries({ queryKey: listMenuItemsQueryKey() });
      onSaved();
    },
  });
  return {
    /** `version` is the serve's when the edit began (DEC-0020). */
    save: ({ version, components }: SetRecipe) => {
      setDone(false);
      act({ version: versions.latest(serveId, version), components });
    },
    clear: () => {
      setDone(false);
      clear();
    },
    pending: pending !== null,
    done,
    refusal: error ? refusalOf(error) : null,
  };
}
