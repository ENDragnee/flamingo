"use client";

import {
  useMutation,
  useQueryClient,
  type NetworkMode,
  type QueryKey,
} from "@tanstack/react-query";
import { useRef } from "react";
import { isGone, isUnanswered, type Refusal } from "./api-refusal";

/** What became of the last action whose record has left its list, said above the list. */
export interface QueueOutcome {
  done: string | null;
  refusal: string | null;
}

interface QueueActionOptions<Action, Answer> {
  /** What the outcome calls the record: "Table 2, round 1", "K-104". */
  name: string;
  send: (action: Action, headers: { "idempotency-key": string }) => Promise<Answer>;
  /** What to say once the action went through, with the server's answer. */
  doneText: (action: Action, answer: Answer) => string;
  refusalOf: (error: unknown) => Refusal;
  /** The query that lists the record, read again after every action. */
  queryKey: QueryKey;
  onOutcome: (outcome: QueueOutcome) => void;
  /** What follows an action that went through, with the server's answer. */
  onDone?: (answer: Answer) => void;
  /** "always" is refused at once with no connection; by default it waits for one, unsaid. */
  networkMode?: NetworkMode;
}

/**
 * Acts on one record of a live queue (a round, a ticket). The record's card
 * goes once it is handled, so `onOutcome` tells the queue; a refusal that
 * leaves the record where it was is `refusal`, for the card itself.
 */
export function useQueueAction<Action, Answer = unknown>({
  name,
  send,
  doneText,
  refusalOf,
  queryKey,
  onOutcome,
  onDone,
  networkMode = "online",
}: QueueActionOptions<Action, Answer>) {
  const queryClient = useQueryClient();
  // An action that got no answer is sent again under the same key, so the
  // server replays its first answer instead of "already handled" (EPIC-03/D9).
  // An answered one is over: the same action later is a new request.
  const unanswered = useRef<{ sent: string; key: string } | null>(null);

  const mutation = useMutation({
    networkMode,
    mutationFn: async (action: Action) => {
      const sent = JSON.stringify(action);
      if (unanswered.current?.sent !== sent) {
        unanswered.current = { sent, key: crypto.randomUUID() };
      }
      return send(action, { "idempotency-key": unanswered.current.key });
    },
    onSuccess: (answer, action) => {
      // Another action may have been sent since; its key stays.
      if (unanswered.current?.sent === JSON.stringify(action)) unanswered.current = null;
      onOutcome({ done: doneText(action, answer), refusal: null });
      onDone?.(answer);
    },
    onError: (error) => {
      if (!isUnanswered(error)) unanswered.current = null;
      if (isGone(error)) {
        onOutcome({ done: null, refusal: `${name}: ${refusalOf(error).message}` });
      }
    },
    // Also after a refusal. The card stays pending until the queue is read, so
    // a second tap can't act on a record that is already handled.
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });

  return {
    act: mutation.mutate,
    clear: mutation.reset,
    /** The action being sent. */
    pending: mutation.isPending ? mutation.variables : null,
    refusal: mutation.error && !isGone(mutation.error) ? refusalOf(mutation.error) : null,
    /** The refusal as it came, for a screen that shows its `details`. */
    error: mutation.error,
  };
}
