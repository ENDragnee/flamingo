import type { HousekeepingRoom } from "@waldo/api-client";
import { isGone, type Refusal } from "@/shared/api-refusal";
import { GROUPS, goneText, occupiedText, stepRefusalOf, type RoomStep } from "./rooms";

/** What can be wrong with a room (EPIC-06/D26). */
export const PROBLEM_KINDS = [
  { kind: "plumbing", label: "Plumbing", prefix: "Plumbing: " },
  { kind: "electrical", label: "Electrical", prefix: "Electrical: " },
  // The details say it all.
  { kind: "other", label: "Other", prefix: "" },
] as const;
export type ProblemKind = (typeof PROBLEM_KINDS)[number]["kind"];

/** The longest note the API takes, the kind included. */
export const NOTE_MAX = 200;

export interface ReportProblems {
  kind?: string;
  details?: string;
}

/** The report to send, "Plumbing: shower is leaking", or what to fix first. */
export function readReport(
  kind: ProblemKind | null,
  typed: string,
): { step: RoomStep; problems?: never } | { step?: never; problems: ReportProblems } {
  const details = typed.trim();
  const prefix = PROBLEM_KINDS.find((one) => one.kind === kind)?.prefix ?? "";
  const room = NOTE_MAX - prefix.length;
  const problems: ReportProblems = {
    ...(kind ? {} : { kind: "Choose the kind of problem" }),
    ...(details
      ? details.length > room && { details: `Use at most ${room} characters` }
      : { details: "Say what is wrong" }),
  };
  return Object.keys(problems).length > 0
    ? { problems }
    : { step: { to: "out_of_order", note: `${prefix}${details}` } };
}

/**
 * Why a room can no longer be reported, or `null` while it can. `now` is the
 * room on the board, `undefined` once it has left it.
 */
export function reportBlockedText(
  number: string,
  now: Pick<HousekeepingRoom, "status" | "outOfOrderNote"> | undefined,
): string | null {
  if (!now) return goneText(number);
  if (GROUPS[now.status].reportable) return null;
  return now.status === "occupied"
    ? occupiedText(number)
    : `Room ${number} is already out of order: ${now.outOfOrderNote}`;
}

/** Why a report was refused. What was typed is still there to send again. */
export function reportRefusalOf(error: unknown, number: string): Refusal {
  return isGone(error)
    ? {
        message: `Room ${number} was changed meanwhile, so it was not reported. Send it again.`,
        fields: {},
      }
    : stepRefusalOf(error, number);
}
