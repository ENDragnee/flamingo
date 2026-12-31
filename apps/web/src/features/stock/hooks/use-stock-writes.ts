"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
  archiveStockItem,
  countStock,
  createStockItem,
  listStockItemsQueryKey,
  receiveStock,
  restoreStockItem,
  updateStockItem,
  wasteStock,
  type CreateStockItem,
  type ListStockItemsResponse,
  type StockItem,
  type UpdateStockItem,
} from "@waldo/api-client";
import { useState } from "react";
import { sendStep } from "@/shared/send-step";
import { useSheetAction } from "@/shared/sheet-action.client";
import {
  amountDoneText,
  countDoneText,
  type AmountDraft,
  type CountAction,
  type StockAmount,
} from "../view-models/movements";
import { stockWriteRefusalOf } from "../view-models/refusals";
import { withItem } from "../view-models/stock";
import { ARCHIVED, stockItemKey } from "./use-stock";

/** What follows a write that went through: the item as the API answers it, and what to say. */
export type OnSaved = (item: StockItem, done: string) => void;

/** Shows an item as a write answered it, before the stock is read again. */
function useShowItem() {
  const queryClient = useQueryClient();
  return (item: StockItem) => {
    queryClient.setQueryData(stockItemKey(item.id), item);
    for (const archived of [false, true]) {
      queryClient.setQueryData<ListStockItemsResponse>(
        listStockItemsQueryKey(archived ? ARCHIVED : undefined),
        (list) => list && { ...list, data: withItem(list.data, item, archived) },
      );
    }
  };
}

interface StockWrite<Action> {
  send: (action: Action, headers: { "idempotency-key": string }) => Promise<StockItem>;
  doneText: (action: Action, item: StockItem) => string;
  onSaved: OnSaved;
}

/**
 * One write on the stock, for a form that stays open when it is refused, so
 * what was typed is kept. The lists, the open item and its history are read
 * again after it, as their keys all start with the list's.
 */
function useStockWrite<Action>(
  { send, doneText, onSaved }: StockWrite<Action>,
  options?: { keepsUnanswered?: boolean },
) {
  const show = useShowItem();
  const write = useSheetAction<Action, { item: StockItem; done: string }>(
    {
      name: "Stock",
      send: async (action, headers) => {
        const item = await send(action, headers);
        return { item, done: doneText(action, item) };
      },
      doneText: (_action, { done }) => done,
      refusalOf: stockWriteRefusalOf,
      queryKey: listStockItemsQueryKey(),
      networkMode: "always",
      // The form says every refusal, and `onSaved` what was done.
      onOutcome: () => undefined,
      onDone: ({ item, done }) => {
        show(item);
        onSaved(item, done);
      },
    },
    options,
  );
  return {
    ...write,
    // Also one that lost a race, which `useQueueAction` leaves to a list.
    refusal: write.error ? stockWriteRefusalOf(write.error) : null,
  };
}

interface SentAmount {
  amount: StockAmount;
  draft: AmountDraft;
}

/**
 * Logs waste or a delivery (EPIC-09/D13). Sent again under another key it
 * would be a second one: while `unanswered`, only the very same request may
 * go again.
 */
export function useStockAmount(onSaved: OnSaved) {
  const [sent, setSent] = useState<SentAmount | null>(null);
  const { send, ...writing } = useStockWrite<StockAmount>(
    {
      send: ({ kind, itemId, body }, headers) => {
        const request = { path: { id: itemId }, headers, throwOnError: true } as const;
        return sendStep(
          kind === "waste" ? wasteStock({ ...request, body }) : receiveStock({ ...request, body }),
        );
      },
      doneText: amountDoneText,
      onSaved,
    },
    { keepsUnanswered: true },
  );
  return {
    ...writing,
    send: (amount: StockAmount, draft: AmountDraft) => {
      setSent({ amount, draft });
      send(amount);
    },
    /** What was sent last, to send the very same again. */
    sent,
  };
}

/** Records a count. It can't be saved twice: a second one finds that the stock moved (EPIC-09/D13). */
export const useStockCount = (onSaved: OnSaved) =>
  useStockWrite<CountAction>({
    send: ({ itemId, body }, headers) =>
      sendStep(countStock({ path: { id: itemId }, headers, body, throwOnError: true })),
    doneText: countDoneText,
    onSaved,
  });

export type ItemSave = { id: null; body: CreateStockItem } | { id: string; body: UpdateStockItem };

/** Adds a stock item, or edits one (EPIC-09/D12). */
export const useSaveItem = (onSaved: OnSaved) =>
  useStockWrite<ItemSave>({
    send: ({ id, body }, headers) =>
      sendStep(
        id === null
          ? createStockItem({ headers, body, throwOnError: true })
          : updateStockItem({ path: { id }, headers, body, throwOnError: true }),
      ),
    doneText: ({ id }) => (id === null ? "Added" : "Saved"),
    onSaved,
  });

interface ItemVersion {
  id: string;
  version: number;
}

/** Takes an item off the stock list; refused while a recipe uses it (EPIC-09/D12). */
export const useArchiveItem = (onSaved: OnSaved) =>
  useStockWrite<ItemVersion>({
    send: ({ id, version }, headers) =>
      sendStep(archiveStockItem({ path: { id }, headers, body: { version }, throwOnError: true })),
    doneText: () => "Archived",
    onSaved,
  });

/** Puts an archived item back on the stock list, with the amount it had (EPIC-09/D12). */
export const useRestoreItem = (onSaved: OnSaved) =>
  useStockWrite<ItemVersion>({
    send: ({ id, version }, headers) =>
      sendStep(restoreStockItem({ path: { id }, headers, body: { version }, throwOnError: true })),
    doneText: () => "Restored",
    onSaved,
  });
