import type { LoungeListDeps } from "@waldo/api";
import { listReservationsView, upcomingReservations } from "@waldo/core/lounge";
import { contextFor } from "@/server/context";

/** The Reservations list and the table board (FEATURE-0505, EPIC-05/D11). */
export const lists: LoungeListDeps = {
  list: (actor, query) => listReservationsView(contextFor(actor), query),
  upcoming: (actor) => upcomingReservations(contextFor(actor)),
};
