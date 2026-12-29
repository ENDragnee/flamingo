"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  listOpenTabs,
  listOpenTabsOptions,
  listOpenTabsQueryKey,
  openTab,
  type OpenTabSummary,
} from "@waldo/api-client";
import { useRef, useState } from "react";
import { isUnanswered, type Refusal } from "@/shared/api-refusal";
import {
  NOT_OPENED,
  openedAfterAll,
  openTabRefusalOf,
  type UnansweredTab,
} from "../view-models/tabs";
import { useGoToBill } from "./use-go-to-bill";

/** The open tabs, oldest first as the server orders them; `undefined` until they are known. */
export function useOpenTabs() {
  const { data, error } = useQuery(listOpenTabsOptions());
  return { tabs: data?.data, error: data ? null : error };
}

/**
 * Opens a tab and goes to its bill. The request takes no `Idempotency-Key`,
 * so one that got no answer may have opened the tab: nothing more is sent
 * until the tabs were read again, and a tab found there is gone to instead.
 */
export function useOpenTab(tabs: readonly OpenTabSummary[], staffId: string) {
  const queryClient = useQueryClient();
  const { go, pending } = useGoToBill();
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const unanswered = useRef<UnansweredTab | null>(null);

  /** The tab the unanswered request opened, if it did. Throws while the tabs can't be read. */
  const findUnanswered = async (sent: UnansweredTab) => {
    const { data } = await listOpenTabs();
    queryClient.setQueryData(listOpenTabsQueryKey(), data);
    unanswered.current = null;
    return openedAfterAll(data.data, sent, staffId);
  };

  const send = async (tabName: string): Promise<string | null> => {
    const earlier = unanswered.current && (await findUnanswered(unanswered.current));
    if (earlier?.tabName === tabName) return earlier.id;
    if (earlier) {
      const message = `The tab for ${earlier.tabName} was opened after all. It is in the list.`;
      setRefusal({ message, fields: {} });
      return null;
    }
    const sent = { tabName, before: new Set(tabs.map(({ id }) => id)) };
    try {
      const { data } = await openTab({ body: { tabName } });
      return data.data.id;
    } catch (error) {
      if (!isUnanswered(error)) throw error;
      unanswered.current = sent;
      const found = await findUnanswered(sent);
      if (found) return found.id;
      setRefusal({ message: NOT_OPENED, fields: {} });
      return null;
    }
  };

  return {
    open: (tabName: string) =>
      go(async () => {
        setRefusal(null);
        try {
          const id = await send(tabName);
          void queryClient.invalidateQueries({ queryKey: listOpenTabsQueryKey() });
          return id;
        } catch (error) {
          setRefusal(openTabRefusalOf(error));
          return null;
        }
      }),
    pending,
    refusal,
    clear: () => setRefusal(null),
  };
}
