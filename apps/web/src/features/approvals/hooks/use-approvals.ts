"use client";

import { useQuery } from "@tanstack/react-query";
import {
  approveRound,
  listApprovalsOptions,
  listApprovalsQueryKey,
  rejectRound,
  type ApprovalQueueEntry,
} from "@waldo/api-client";
import { useQueueAction, type QueueOutcome } from "@/shared/queue-action.client";
import { decidedText, decisionRefusalOf, roundName, type Decision } from "../view-models/approvals";

/** The rounds waiting, oldest first as the server orders them; `undefined` until they are known. */
export function useApprovalQueue() {
  const { data, error } = useQuery(listApprovalsOptions());
  return { queue: data?.data, error: data ? null : error };
}

/** Approves or rejects one round. */
export function useDecision(entry: ApprovalQueueEntry, onOutcome: (outcome: QueueOutcome) => void) {
  const { act, clear, pending, refusal } = useQueueAction<Decision>({
    name: roundName(entry),
    send: (decision, headers) => {
      const request = { path: { id: entry.round.id }, headers };
      return decision.kind === "approve"
        ? approveRound(request)
        : rejectRound({ ...request, body: decision.body });
    },
    doneText: (decision) => decidedText(entry, decision),
    refusalOf: decisionRefusalOf,
    queryKey: listApprovalsQueryKey(),
    onOutcome,
  });
  return { decide: act, clear, pending: pending?.kind ?? null, refusal };
}
