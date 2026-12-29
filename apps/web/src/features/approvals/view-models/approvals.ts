import {
  ApiError,
  type ApprovalQueueEntry,
  type RejectReason,
  type RejectRound,
  type RoundItem,
} from "@waldo/api-client";
import { refusalOf } from "@/shared/api-refusal";

/** The four reasons of the cashier-approval spec, in its order. */
export const REJECT_REASONS: readonly { reason: RejectReason; label: string }[] = [
  { reason: "item_unavailable", label: "Item unavailable" },
  { reason: "wrong_table", label: "Wrong table" },
  { reason: "needs_clarification", label: "Needs clarification" },
  { reason: "other", label: "Other" },
];

/** What the cashier decides about one round. */
export type Decision = { kind: "approve" } | { kind: "reject"; body: RejectRound };

export interface RejectionProblems {
  reason?: string;
  note?: string;
}

/** The rejection as chosen, or what is missing from it. Only "Other" takes a note. */
export function readRejection(
  reason: RejectReason | null,
  note: string,
): { body: RejectRound } | { problems: RejectionProblems } {
  if (!reason) return { problems: { reason: "Choose a reason" } };
  if (reason !== "other") return { body: { reason } };
  const said = note.trim();
  return said ? { body: { reason, note: said } } : { problems: { note: "Say what is wrong" } };
}

/** Where the round goes once approved: "the bar", "the kitchen" or both. */
export function destination(items: readonly RoundItem[]): string {
  const stations = new Set(items.map(({ station }) => station));
  if (stations.size > 1) return "the bar and the kitchen";
  return stations.has("bar") ? "the bar" : "the kitchen";
}

/** "Table 2, round 1". */
export const roundName = ({ bill, round }: ApprovalQueueEntry): string =>
  `${bill.label}, round ${round.seq}`;

/** What to tell the cashier after a decision went through. */
export function decidedText(entry: ApprovalQueueEntry, decision: Decision): string {
  return decision.kind === "approve"
    ? `${roundName(entry)}: approved and sent to ${destination(entry.round.items)}.`
    : `${roundName(entry)}: sent back to ${entry.owner.name}.`;
}

/** The round is no longer waiting: another cashier was first, or it is gone. */
export const isGone = (error: unknown): boolean =>
  error instanceof ApiError && (error.code === "record_changed" || error.code === "not_found");

/** No answer came, so the decision may or may not have been made. */
export const isUnanswered = (error: unknown): boolean =>
  !(error instanceof ApiError) || error.status === 0 || error.status >= 500;

export const decisionRefusalOf = (error: unknown) =>
  refusalOf(error, {
    changedElsewhere: "This round was already handled.",
    notFound: "This round is no longer waiting.",
  });
