"use client";

import { useQuery } from "@tanstack/react-query";
import {
  listPaymentReviewOptions,
  listPaymentReviewQueryKey,
  markPaymentReviewed,
  type PaymentReviewEntry,
} from "@waldo/api-client";
import { useQueueAction, type QueueOutcome } from "@/shared/queue-action.client";
import { entryName, reviewRefusalOf } from "../view-models/review";

/** The payments not yet reviewed, in the server's order (oldest first). */
export function usePaymentReview() {
  const { data, error } = useQuery(listPaymentReviewOptions());
  return { entries: data?.data, error: data ? null : error };
}

/** Marks one payment reviewed (EPIC-04/D10). */
export function useMarkReviewed(
  entry: PaymentReviewEntry,
  onOutcome: (outcome: QueueOutcome) => void,
) {
  const name = entryName(entry);
  const { act, pending, refusal } = useQueueAction({
    name,
    send: (id: string, headers) => markPaymentReviewed({ path: { id }, headers }),
    doneText: () => `Reviewed: ${name}.`,
    refusalOf: reviewRefusalOf,
    queryKey: listPaymentReviewQueryKey(),
    onOutcome,
  });
  return { markReviewed: () => act(entry.payment.id), pending: pending !== null, refusal };
}
