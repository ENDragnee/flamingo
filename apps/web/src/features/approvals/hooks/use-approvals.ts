"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  approveRound,
  listApprovalsOptions,
  listApprovalsQueryKey,
  rejectRound,
  type ApprovalQueueEntry,
} from "@waldo/api-client";
import { useRef } from "react";
import {
  decidedText,
  decisionRefusalOf,
  isGone,
  isUnanswered,
  roundName,
  type Decision,
} from "../view-models/approvals";

/** The rounds waiting, oldest first as the server orders them; `undefined` until they are known. */
export function useApprovalQueue() {
  const { data, error } = useQuery(listApprovalsOptions());
  return { queue: data?.data, error: data ? null : error };
}

/** What became of the last decision whose round has left the queue. */
export interface DecisionOutcome {
  done: string | null;
  refusal: string | null;
}

/**
 * Approves or rejects one round. The round's card goes once it is decided, so
 * `onOutcome` tells the queue; a refusal that leaves the round waiting is
 * `refusal`, for the card itself.
 */
export function useDecision(
  entry: ApprovalQueueEntry,
  onOutcome: (outcome: DecisionOutcome) => void,
) {
  const queryClient = useQueryClient();
  // A decision that got no answer is sent again under the same key, so the
  // server replays its first answer instead of "already handled" (EPIC-03/D9).
  const unanswered = useRef<{ sent: string; key: string } | null>(null);

  const decide = useMutation({
    mutationFn: async (decision: Decision) => {
      const sent = JSON.stringify(decision);
      if (unanswered.current?.sent !== sent) {
        unanswered.current = { sent, key: crypto.randomUUID() };
      }
      const request = {
        path: { id: entry.round.id },
        headers: { "idempotency-key": unanswered.current.key },
      };
      if (decision.kind === "approve") await approveRound(request);
      else await rejectRound({ ...request, body: decision.body });
    },
    onSuccess: (_, decision) => onOutcome({ done: decidedText(entry, decision), refusal: null }),
    onError: (error) => {
      if (!isUnanswered(error)) unanswered.current = null;
      if (isGone(error)) {
        onOutcome({
          done: null,
          refusal: `${roundName(entry)}: ${decisionRefusalOf(error).message}`,
        });
      }
    },
    // Also after a refusal. The card stays pending until the queue is read, so
    // a second tap can't decide a round that is already decided.
    onSettled: () => queryClient.invalidateQueries({ queryKey: listApprovalsQueryKey() }),
  });

  return {
    decide: decide.mutate,
    clear: decide.reset,
    /** The decision being sent. */
    pending: decide.isPending ? decide.variables.kind : null,
    refusal: decide.error && !isGone(decide.error) ? decisionRefusalOf(decide.error) : null,
  };
}
