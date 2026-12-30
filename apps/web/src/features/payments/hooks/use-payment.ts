"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getBillPaymentOptions,
  getBillPaymentQueryKey,
  getBillQueryKey,
  getDayClosePreviewQueryKey,
  getTableBoardQueryKey,
  listOpenTabsQueryKey,
  recordPayment,
  type BillPayment,
  type GetBillPaymentResponse,
} from "@waldo/api-client";
import { useLayoutEffect, useRef } from "react";
import { useQueueAction, type QueueOutcome } from "@/shared/queue-action.client";
import { paidText, paymentRefusalOf, type SentPayment } from "../view-models/payments";

const pathOf = (id: string) => ({ path: { id } });

/** What the bill owes and how it is being paid; `undefined` until it is known. */
export function useBillPayment(billId: string, enabled: boolean) {
  const { data, error } = useQuery({
    ...getBillPaymentOptions(pathOf(billId)),
    enabled,
    // Money is taken by it, so it is read each time the sheet opens.
    staleTime: 0,
  });
  return { payment: data?.data, error: data ? null : error };
}

/**
 * Pays one part of a bill (EPIC-04/D4). It belongs above the sheet's own
 * contents: a payment that got no answer keeps its `Idempotency-Key` when the
 * sheet is closed and opened again.
 */
export function useRecordPayment(billId: string, onOutcome: (outcome: QueueOutcome) => void) {
  const queryClient = useQueryClient();
  const queryKey = getBillPaymentQueryKey(pathOf(billId));
  // Taps come faster than React draws the button as pending.
  const sending = useRef(false);
  const { act, clear, pending, refusal } = useQueueAction<SentPayment, BillPayment>({
    name: "Not taken",
    send: async ({ partId, body }, headers) =>
      (await recordPayment({ ...pathOf(partId), body, headers })).data.data,
    doneText: paidText,
    refusalOf: paymentRefusalOf,
    queryKey,
    onOutcome,
    onDone: (payment) => {
      queryClient.setQueryData<GetBillPaymentResponse>(queryKey, { data: payment });
      // The other lists the bill is on. A bartender does not hear `floor`.
      for (const key of [
        getBillQueryKey(pathOf(billId)),
        getDayClosePreviewQueryKey(),
        getTableBoardQueryKey(),
        listOpenTabsQueryKey(),
      ]) {
        void queryClient.invalidateQueries({ queryKey: key });
      }
    },
  });

  // Next keeps this screen when it is left; what it said is old by then.
  useLayoutEffect(
    () => () => {
      sending.current = false;
      clear();
    },
    [clear],
  );

  const pay = (payment: SentPayment) => {
    if (sending.current) return;
    sending.current = true;
    act(payment, { onSettled: () => (sending.current = false) });
  };
  return { pay, clear, pending: pending !== null, refusal };
}
