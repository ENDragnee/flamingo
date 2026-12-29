"use client";

import { useQuery } from "@tanstack/react-query";
import {
  attendCall,
  listCallsOptions,
  listCallsQueryKey,
  openBill,
  type TableCall,
} from "@waldo/api-client";
import { refusalReason } from "@/shared/api-refusal";
import { useQueueAction, type QueueOutcome } from "@/shared/queue-action.client";
import { attendRefusalOf, lockedText } from "../view-models/calls";
import { canUse, findTable, openBillRefusalOf } from "../view-models/tables";
import { useGoToBill } from "./use-go-to-bill";
import { useReadBoard } from "./use-tables";

/** The open guest calls, oldest first as the server orders them; `undefined` until they are known. */
export function useCalls() {
  const { data, error } = useQuery(listCallsOptions());
  return { calls: data?.data, error: data ? null : error };
}

/** Attends one call (EPIC-03/D7); `onAttended` gets it as the server answered. */
export function useAttend(
  call: TableCall,
  onOutcome: (outcome: QueueOutcome) => void,
  onAttended: (call: TableCall) => void,
) {
  return useQueueAction<"attend", TableCall>({
    name: call.table.label,
    send: async (_, headers) => (await attendCall({ path: { id: call.id }, headers })).data.data,
    doneText: () => `You are attending ${call.table.label}.`,
    refusalOf: attendRefusalOf,
    queryKey: listCallsQueryKey(),
    onOutcome,
    onDone: onAttended,
  });
}

/**
 * Opens the table of a call just attended, as a tap on it would. Any waiter
 * may attend any call, so it may be another waiter's table, which they can't
 * open: they go to its bill if it has one, and otherwise are told whose it is.
 */
export function useOpenAttended(staffId: string, onOutcome: (outcome: QueueOutcome) => void) {
  const { go, pending } = useGoToBill();
  const readBoard = useReadBoard();

  const openTable = async (tableId: string): Promise<string | null> => {
    try {
      return (await openBill({ body: { tableId } })).data.data.id;
    } catch (error) {
      // Assigned to someone else since the call was read.
      if (refusalReason(error) === "table_locked") return null;
      throw error;
    }
  };

  const open = (call: TableCall) =>
    go(async () => {
      try {
        const opened = canUse(call, staffId) ? await openTable(call.table.id) : null;
        if (opened) return opened;
        const table = findTable(await readBoard(), call.table.id);
        if (table?.bill) return table.bill.id;
        onOutcome({ done: lockedText(call, table?.waiter ?? call.waiter), refusal: null });
      } catch (error) {
        onOutcome({
          done: null,
          refusal: `${call.table.label}: ${openBillRefusalOf(error).message}`,
        });
      }
      return null;
    });
  return { open, pending };
}
