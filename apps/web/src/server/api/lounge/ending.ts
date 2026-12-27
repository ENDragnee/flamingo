import type { LoungeEndingDeps } from "@waldo/api";
import { cancelReservation, leftWithoutOrdering, markNoShow } from "@waldo/core/lounge";
import { contextFor } from "@/server/context";

/**
 * Cancel, no-show and "Left without ordering" (FEATURE-0504; EPIC-05/D9,
 * D10), from `@waldo/core/lounge`. `endWithBill` is not here: `billing`
 * calls it inside its own transactions.
 */
export const ending: LoungeEndingDeps = {
  cancel: (actor, id, input, headers) => cancelReservation(contextFor(actor, headers), id, input),
  noShow: (actor, id, headers) => markNoShow(contextFor(actor, headers), id),
  left: (actor, id, headers) => leftWithoutOrdering(contextFor(actor, headers), id),
};
