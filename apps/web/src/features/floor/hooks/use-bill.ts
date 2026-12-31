"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  editRejectedRound,
  getBill,
  getBillOptions,
  getBillQueryKey,
  getOrderableMenuQueryKey,
  getServingsLeftQueryKey,
  getTableBoardQueryKey,
  listOpenTabsQueryKey,
  markTicketServed,
  sendRound,
  type Bill,
  type GetBillResponse,
  type Round,
  type RoundTicket,
} from "@waldo/api-client";
import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { isGone, isUnanswered } from "@/shared/api-refusal";
import { useQueueAction, type QueueOutcome } from "@/shared/queue-action.client";
import { draftOf, roundRefusalOf, sendProblemOf, serveRefusalOf } from "../view-models/bills";
import { useOneAtATime } from "./use-one-at-a-time";

const pathOf = (id: string) => ({ path: { id } });

/** One bill with its rounds; `undefined` until it is known. */
export function useBill(id: string) {
  const { data, error } = useQuery({
    ...getBillOptions(pathOf(id)),
    // Read whenever the screen is shown: a bartender does not hear every change to a bill.
    staleTime: 0,
  });
  return { bill: data?.data, error: data ? null : error };
}

/**
 * The bill as it is at every draw. `useQuery` hands new data on a moment later,
 * so what is drawn from it with this screen's own state can disagree for a frame.
 */
export function useLatestBill(bill: Bill): Bill {
  const queryClient = useQueryClient();
  const queryKey = getBillQueryKey(pathOf(bill.id));
  const subscribe = useCallback(
    (onChange: () => void) => queryClient.getQueryCache().subscribe(onChange),
    [queryClient],
  );
  const read = () => queryClient.getQueryData<GetBillResponse>(queryKey)?.data ?? bill;
  return useSyncExternalStore(subscribe, read, read);
}

/** The bill as this screen last got it, for what must not wait until React draws. */
export function useBillCache(id: string) {
  const queryClient = useQueryClient();
  const queryKey = getBillQueryKey(pathOf(id));

  /**
   * Draws a bill a write answered with. A read already under way may be older,
   * so it is dropped. `along` is what changes with the bill, in the same draw.
   */
  const save = async (bill: Bill, along?: () => void) => {
    await queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData<GetBillResponse>(queryKey, { data: bill });
    along?.();
  };
  return {
    current: () => queryClient.getQueryData<GetBillResponse>(queryKey)?.data,
    save,
    /** Reads the bill now. Throws when it can't. */
    read: async (along?: () => void): Promise<Bill> => {
      const bill = (await getBill(pathOf(id))).data.data;
      await save(bill, along);
      return bill;
    },
    /** After the last write: reads the bill again, and the lists it is on when they are next shown. */
    refresh: () => {
      for (const key of [queryKey, getTableBoardQueryKey(), listOpenTabsQueryKey()]) {
        void queryClient.invalidateQueries({ queryKey: key });
      }
    },
    /**
     * After the API refused something the menu offered: it sold out, ran out or
     * has another price. Not everyone hears that signal (ARCH-007 §13).
     */
    refreshMenu: () => {
      for (const key of [getOrderableMenuQueryKey(), getServingsLeftQueryKey()]) {
        void queryClient.invalidateQueries({ queryKey: key });
      }
    },
  };
}

/**
 * A draft as it is sent. One whose lines changed is a new request, under a new
 * key. So is one the cashier sent back since: `version` tells it apart from a
 * send that went through but whose answer was lost.
 */
interface SentDraft {
  id: string;
  seq: number;
  version: number;
  lines: readonly (readonly [serveId: string, quantity: number, note: string | null])[];
}

/** Sends the draft to the cashier, once everything tapped before is saved (EPIC-03/D4). */
export function useSendRound(
  bill: Bill,
  /** Saves what is left; false when something could not be. */
  saved: () => Promise<boolean>,
  onOutcome: (outcome: QueueOutcome) => void,
) {
  const { current, save, refreshMenu } = useBillCache(bill.id);
  const { run, pending: saving } = useOneAtATime();
  const [sentId, setSentId] = useState<string | null>(null);
  const draft = draftOf(bill);
  // Next keeps this screen when it is left; what it said is old by then.
  useLayoutEffect(() => () => setSentId(null), []);
  const { act, pending, refusal, error } = useQueueAction<SentDraft, Bill>({
    name: draft ? `Round ${draft.seq}` : "This round",
    send: async ({ id }, headers) => {
      try {
        return (await sendRound({ ...pathOf(id), headers })).data.data;
      } catch (refused) {
        if (sendProblemOf(refused)) refreshMenu();
        throw refused;
      }
    },
    doneText: ({ seq }) => `Round ${seq} was sent to the cashier.`,
    refusalOf: roundRefusalOf,
    queryKey: getBillQueryKey(pathOf(bill.id)),
    onOutcome,
    onDone: (answer) => void save(answer),
  });

  const send = () => {
    if (pending) return;
    run(async () => {
      if (!(await saved())) return;
      const latest = current();
      const round = latest && draftOf(latest);
      if (!round) return;
      setSentId(round.id);
      const lines = round.items.map((line) => [line.serveId, line.quantity, line.note] as const);
      act({ id: round.id, seq: round.seq, version: round.version, lines });
    });
  };
  // A send that got no answer may have gone through: what it said is not about the next draft.
  const mine = draft !== undefined && draft.id === sentId;
  return {
    send,
    pending: saving || pending !== null,
    refusal: mine ? refusal : null,
    error: mine ? error : null,
  };
}

/** Takes a rejected round back to draft (EPIC-03/D4). The request takes no `Idempotency-Key`. */
export function useEditRound(billId: string, saved: () => Promise<boolean>, onEditing: () => void) {
  const { save, read, refresh } = useBillCache(billId);
  const { run, pending } = useOneAtATime();
  const [refusal, setRefusal] = useState<{ round: Round; message: string } | null>(null);
  useLayoutEffect(() => () => setRefusal(null), []);

  const edit = (round: Round) =>
    run(async () => {
      setRefusal(null);
      if (!(await saved())) return;
      try {
        await save((await editRejectedRound(pathOf(round.id))).data.data);
        onEditing();
      } catch (error) {
        const bill = await read().catch(() => null);
        const became = bill?.rounds.find(({ id }) => id === round.id)?.status;
        // It got no answer, or was asked twice, and went through.
        if ((isUnanswered(error) || isGone(error)) && became === "draft") onEditing();
        else setRefusal({ round, message: roundRefusalOf(error).message });
      }
      refresh();
    });
  return { edit, pending, refusal };
}

/** Marks one of the bill's ready tickets served (EPIC-03/D6). */
export function useServeTicket(
  billId: string,
  { id, label }: RoundTicket,
  onOutcome: (outcome: QueueOutcome) => void,
) {
  const { act, clear, pending, refusal } = useQueueAction<{ id: string }>({
    name: label,
    send: (ticket, headers) => markTicketServed({ ...pathOf(ticket.id), headers }),
    doneText: () => `${label} is served.`,
    refusalOf: serveRefusalOf,
    queryKey: getBillQueryKey(pathOf(billId)),
    onOutcome,
  });
  // Taps come faster than React draws the button as pending.
  const serving = useRef(false);
  // Next keeps this screen when it is left; what it said is old by then.
  useLayoutEffect(
    () => () => {
      serving.current = false;
      clear();
    },
    [clear],
  );

  const serve = () => {
    if (serving.current) return;
    serving.current = true;
    act({ id }, { onSettled: () => (serving.current = false) });
  };
  return { serve, pending: pending !== null, refusal };
}
