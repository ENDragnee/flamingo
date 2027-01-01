import { addDays, localDateOf } from "@waldo/shared";
import { BARTENDER, CASHIER, FRONT_DESK } from "./accounts.ts";

/**
 * Audit entries from before the tests ran, for the activity log: no route can
 * write one dated yesterday. `reset-database.ts` adds them; nothing can change
 * or delete them.
 */

/** `VenueSettings.timezone`'s default, which the end-to-end database keeps. */
const VENUE_TIME_ZONE = "Africa/Addis_Ababa";

/** The venue's date yesterday. */
export const yesterday = () => addDays(localDateOf(new Date(), VENUE_TIME_ZONE), -1);

/** The booking whose history is looked at: two entries each day. */
const BOOKING = "e2e-history-booking";

/**
 * What the cashier, the bartender and front desk did, told apart by the
 * reasons. An entry with no `entityId` is about a record of its own.
 */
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
  {
    account: FRONT_DESK,
    action: "booking.changed",
    entityType: "booking",
    entityId: BOOKING,
    reason: "E2E history: one more night",
    before: { nights: 2 },
    after: { nights: 3 },
  },
  {
    account: FRONT_DESK,
    action: "booking.departure-changed",
    entityType: "booking",
    entityId: BOOKING,
    reason: "E2E history: a late flight",
    before: { checkOutDate: "2026-12-14" },
    after: { checkOutDate: "2026-12-15" },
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
