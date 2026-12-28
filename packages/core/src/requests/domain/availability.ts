import type { RequestAvailability } from "@waldo/contracts";
import type { LocalDate } from "../../inn";

/**
 * The queue's availability hint (EPIC-08/D10): worked out when the queue is
 * read, never stored. Confirming runs the real rules (D11), so a stale hint
 * is caught there. `inn.requestRoomAvailability` and
 * `lounge.requestTableAvailability` (FEATURE-0803) answer these.
 */

/**
 * A room request's verdict: for the chosen type, or with no type the best
 * type that takes the party. `freeCount` is the smallest free count over
 * the nights; `fullNights` are the nights with no room free.
 */
export type RoomAvailabilityVerdict =
  | { verdict: "free"; freeCount: number }
  | { verdict: "not_available"; freeCount: number; fullNights: LocalDate[] };

/** A lounge request's verdict: the live tables left that seat the party then. */
export interface TableAvailabilityVerdict {
  verdict: "free" | "not_available";
  freeCount: number;
}

/** "Date passed" wins over both (D3, D10), with no count. */
export const DATE_PASSED: RequestAvailability = {
  verdict: "date_passed",
  freeCount: null,
  fullNights: [],
};

/** The hint as the queue shows it: `DATE_PASSED` when the date has passed, else the verdict. */
export function availabilityOf(
  passed: boolean,
  verdict: RoomAvailabilityVerdict | TableAvailabilityVerdict,
): RequestAvailability {
  if (passed) return DATE_PASSED;
  return {
    verdict: verdict.verdict,
    freeCount: verdict.freeCount,
    fullNights: "fullNights" in verdict ? verdict.fullNights : [],
  };
}
