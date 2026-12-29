import { ApiError } from "@waldo/api-client";
import { parseEtb, type Santim } from "@waldo/shared";
import { refusalOf as sharedRefusalOf, type Refusal } from "@/shared/api-refusal";

/** The cash counted into the drawer, as typed in birr. An empty drawer is 0, typed on purpose. */
export function readFloat(typed: string): { float: Santim } | { problem: string } {
  if (!typed.trim()) return { problem: "Enter the cash in the drawer, or 0 if it is empty" };
  const float = parseEtb(typed);
  return float === null ? { problem: "Enter an amount in birr, like 2000 or 2000.50" } : { float };
}

/** Why the day was not opened. */
export function openDayRefusalOf(error: unknown): Refusal {
  if (isAlreadyOpen(error)) {
    return {
      message: "The day is already open. The float you entered was not saved.",
      fields: {},
    };
  }
  const changed = "Someone else just changed the day. Check it, then try again.";
  return sharedRefusalOf(error, { changedElsewhere: changed, notFound: changed });
}

function isAlreadyOpen(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  const { details } = error;
  return (
    typeof details === "object" &&
    details !== null &&
    "reason" in details &&
    details.reason === "day_already_open"
  );
}

const DATE = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});

/** "2026-12-29" as "Tuesday 29 December". It is the venue's date already, so no zone applies. */
export const dayName = (businessDate: string): string =>
  DATE.format(new Date(`${businessDate}T00:00:00Z`)).replace(",", "");

/** A moment as this device's clock shows it: "09:05". */
export const clockTime = (moment: string): string =>
  new Date(moment).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
