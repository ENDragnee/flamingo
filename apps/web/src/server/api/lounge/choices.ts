import type { LoungeChoiceDeps } from "@waldo/api";
import { bookingPlaces, servingWaiters } from "@waldo/core/lounge";
import { contextFor } from "@/server/context";

/** What the booking form and the seat dialog choose from (EPIC-05/D3, D8). */
export const choices: LoungeChoiceDeps = {
  places: (actor) => bookingPlaces(contextFor(actor)),
  waiters: (actor) => servingWaiters(contextFor(actor)),
};
