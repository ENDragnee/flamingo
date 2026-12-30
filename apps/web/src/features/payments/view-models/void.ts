import type { Bill } from "@waldo/api-client";
import { isUnanswered, refusalOf, type Refusal } from "@/shared/api-refusal";

/** What a void does, said before it is sent (EPIC-04/D6). */
export const voidEffects = (kind: Bill["kind"]): readonly string[] => [
  "The bill closes unpaid.",
  kind === "table" ? "Its table is free for other guests." : "The tab is closed.",
  "What the bar and the kitchen have not served yet is cancelled.",
];

/** What to say once the bill was voided. `name` is its table, or the tab's name. */
export const voidedText = (kind: Bill["kind"], name: string): string =>
  kind === "table" ? `Bill voided. ${name} is free.` : `Bill voided. The tab ${name} is closed.`;

/** What became of a bill that can no longer be voided, or `null` while it is open. */
export function closedText(status: Bill["status"]): string | null {
  if (status === "voided") return "This bill was voided.";
  return status === "paid" ? "This bill is paid and closed." : null;
}

/** Why the bill was not voided: a payment, a waiting charge or a closed bill, in the API's words. */
export function voidRefusalOf(error: unknown): Refusal {
  if (isUnanswered(error)) {
    return {
      message: "No answer came from the server. If the bill is still open, try again.",
      fields: {},
    };
  }
  return refusalOf(error, {
    changedElsewhere: "This bill was already closed.",
    notFound: "There is no such bill.",
  });
}
