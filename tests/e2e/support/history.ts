import { addDays, localDateOf } from "@waldo/shared";
import { BARTENDER, CASHIER } from "./accounts.ts";

/**
 * Audit entries from before the tests ran, for the activity log: no route can
 * write one dated yesterday. `reset-database.ts` adds them; nothing can change
 * or delete them.
 */

/** `VenueSettings.timezone`'s default, which the end-to-end database keeps. */
const VENUE_TIME_ZONE = "Africa/Addis_Ababa";

/** The venue's date yesterday. */
export const yesterday = () => addDays(localDateOf(new Date(), VENUE_TIME_ZONE), -1);

/** What the cashier and the bartender did, told apart by the reasons. */
export const HISTORY = [
  {
    account: CASHIER,
    action: "bill.voided",
    entityType: "bill",
    reason: "E2E history: the guests left",
    before: { status: "open" },
    after: { status: "voided", roundsRejected: 1 },
  },
  {
    account: CASHIER,
    action: "round.rejected",
    entityType: "round",
    reason: "E2E history: the wrong table",
    before: { status: "pending" },
    after: { status: "rejected" },
  },
  {
    account: BARTENDER,
    action: "menu.sold-out",
    entityType: "menu-item",
    reason: "E2E history: the keg is empty",
    before: { soldOut: false },
    after: { soldOut: true },
  },
] as const;

/**
 * When the history happened: noon yesterday, and noon today as well, so that
 * "yesterday" still has it when midnight passes during the run.
 */
export function historyTimes(): Date[] {
  // Addis Ababa is three hours ahead of UTC all year.
  return [yesterday(), addDays(yesterday(), 1)].map((date) => new Date(`${date}T09:00:00Z`));
}
