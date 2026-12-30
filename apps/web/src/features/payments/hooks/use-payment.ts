"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  applyAdjustment,
  approveAdjustment,
  declineAdjustment,
  getBillOptions,
  getBillPaymentOptions,
  getBillPaymentQueryKey,
  getBillQueryKey,
  getDayClosePreviewQueryKey,
  getTableBoardQueryKey,
  listApprovalsQueryKey,
  listOpenTabsQueryKey,
  recordPayment,
  removeAdjustment,
  splitBill,
  voidBill,
  type BillPayment,
  type GetBillPaymentResponse,
} from "@waldo/api-client";
import { useLayoutEffect, useRef } from "react";
import { useQueueAction, type QueueOutcome } from "@/shared/queue-action.client";
import {
  adjustedText,
  adjustmentRefusalOf,
  decidedText,
  decisionRefusalOf,
  type SentAdjustment,
  type SentDecision,
} from "../view-models/adjustments";
import { linesOf, splitRefusalOf, splitText, type SentSplit } from "../view-models/split";
import { paidText, paymentRefusalOf, type SentPayment } from "../view-models/payments";
import { voidRefusalOf } from "../view-models/void";

export const pathOf = (id: string) => ({ path: { id } });

/** The other lists a bill is on, once a part of it is paid. A bartender does not hear `floor`. */
export const paidBillKeys = (billId: string) => [
  getBillQueryKey(pathOf(billId)),
  getDayClosePreviewQueryKey(),
  getTableBoardQueryKey(),
  listOpenTabsQueryKey(),
];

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

/** The bill's lines, to split by item or to name what a discount is on; `undefined` until they are known. */
export function useBillLines(billId: string, enabled: boolean) {
  const { data, error } = useQuery({ ...getBillOptions(pathOf(billId)), enabled, staleTime: 0 });
  return { lines: data && linesOf(data.data), error: data ? null : error };
}

/** `useQueueAction` for the sheet: one request at a time, and nothing said once the screen is left. */
export function useSheetAction<Action, Answer = BillPayment>(
  options: Parameters<typeof useQueueAction<Action, Answer>>[0],
) {
  // Taps come faster than React draws the button as pending.
  const sending = useRef(false);
  const { act, clear, pending, refusal, error } = useQueueAction(options);

  // Next keeps this screen when it is left; what it said is old by then.
  useLayoutEffect(
    () => () => {
      sending.current = false;
      clear();
    },
    [clear],
  );

  const send = (action: Action) => {
    if (sending.current) return;
    sending.current = true;
    act(action, { onSettled: () => (sending.current = false) });
  };
  return {
    send,
    /** Forgets the last refusal. What is being sent goes on. */
    clear: () => {
      if (!sending.current) clear();
    },
    pending: pending !== null,
    refusal,
    /** The refusal as it came, for its `details`. */
    error,
  };
}

/**
 * Pays one part of a bill (EPIC-04/D4). It belongs above the sheet's own
 * contents: a payment that got no answer keeps its `Idempotency-Key` when the
 * sheet is closed and opened again.
 */
export function useRecordPayment(billId: string, onOutcome: (outcome: QueueOutcome) => void) {
  const queryClient = useQueryClient();
  const queryKey = getBillPaymentQueryKey(pathOf(billId));
  return useSheetAction<SentPayment>({
    name: "Not taken",
    send: async ({ partId, body }, headers) =>
      (await recordPayment({ ...pathOf(partId), body, headers })).data.data,
    doneText: paidText,
    refusalOf: paymentRefusalOf,
    queryKey,
    onOutcome,
    onDone: (payment) => {
      queryClient.setQueryData<GetBillPaymentResponse>(queryKey, { data: payment });
      for (const key of paidBillKeys(billId)) {
        void queryClient.invalidateQueries({ queryKey: key });
      }
    },
  });
}

/** Splits the bill, or makes it one part again (EPIC-04/D3). It belongs beside `useRecordPayment`. */
export function useSplitBill(billId: string, onOutcome: (outcome: QueueOutcome) => void) {
  const queryClient = useQueryClient();
  const queryKey = getBillPaymentQueryKey(pathOf(billId));
  return useSheetAction<SentSplit>({
    name: "Not split",
    send: async ({ body }, headers) =>
      (await splitBill({ ...pathOf(billId), body, headers })).data.data,
    doneText: splitText,
    refusalOf: splitRefusalOf,
    queryKey,
    onOutcome,
    onDone: (payment) =>
      queryClient.setQueryData<GetBillPaymentResponse>(queryKey, { data: payment }),
  });
}

/**
 * What follows a change of the discounts: the bill as answered, and the
 * cashier's list of open bills, whose totals are after discounts. A discount
 * drops the bill's parts, and only reading the bill makes new ones.
 */
function useShowAdjusted(billId: string) {
  const queryClient = useQueryClient();
  const queryKey = getBillPaymentQueryKey(pathOf(billId));
  return {
    queryKey,
    onDone: (payment: BillPayment) => {
      queryClient.setQueryData<GetBillPaymentResponse>(queryKey, { data: payment });
      void queryClient.invalidateQueries({ queryKey: getDayClosePreviewQueryKey() });
    },
  };
}

/** Applies a discount or a free item, or removes one (EPIC-04/D5). It belongs beside `useRecordPayment`. */
export function useAdjustBill(billId: string, onOutcome: (outcome: QueueOutcome) => void) {
  return useSheetAction<SentAdjustment>({
    name: "Not changed",
    send: async (sent, headers) =>
      (sent.type === "apply"
        ? await applyAdjustment({ ...pathOf(billId), body: sent.body, headers })
        : await removeAdjustment({ ...pathOf(sent.id), headers })
      ).data.data,
    doneText: adjustedText,
    refusalOf: adjustmentRefusalOf,
    onOutcome,
    ...useShowAdjusted(billId),
  });
}

/** Admin's decision on a discount above the limit (EPIC-04/D5). */
export function useDecideAdjustment(billId: string, onOutcome: (outcome: QueueOutcome) => void) {
  return useSheetAction<SentDecision>({
    name: "Not saved",
    send: async ({ id, decision }, headers) =>
      (
        await (decision === "approve" ? approveAdjustment : declineAdjustment)({
          ...pathOf(id),
          headers,
        })
      ).data.data,
    doneText: decidedText,
    refusalOf: decisionRefusalOf,
    onOutcome,
    ...useShowAdjusted(billId),
  });
}

/** Voids the bill, for whoever holds `billing.bill.void` (EPIC-04/D6). It belongs above the sheet's own contents. */
export function useVoidBill(
  billId: string,
  { doneText, onOutcome }: { doneText: string; onOutcome: (outcome: QueueOutcome) => void },
) {
  const queryClient = useQueryClient();
  return useSheetAction<{ reason: string }>({
    name: "Not voided",
    send: async (body, headers) => (await voidBill({ ...pathOf(billId), body, headers })).data.data,
    doneText: () => doneText,
    refusalOf: voidRefusalOf,
    queryKey: getBillQueryKey(pathOf(billId)),
    onOutcome,
    onDone: (payment) => {
      queryClient.setQueryData<GetBillPaymentResponse>(getBillPaymentQueryKey(pathOf(billId)), {
        data: payment,
      });
      // The other lists the bill, or a round of it that waited, was on.
      for (const key of [
        getDayClosePreviewQueryKey(),
        getTableBoardQueryKey(),
        listOpenTabsQueryKey(),
        listApprovalsQueryKey(),
      ]) {
        void queryClient.invalidateQueries({ queryKey: key });
      }
    },
  });
}
