import type { LoungeSeatingDeps } from "@waldo/api";
import { listSeatableTables, seatReservation } from "@waldo/core/lounge";
import { contextFor } from "@/server/context";

/** Seating and the seatable tables (FEATURE-0503, EPIC-05/D8). */
export const seating: LoungeSeatingDeps = {
  seat: (actor, id, input, headers) => seatReservation(contextFor(actor, headers), id, input),
  seatableTables: (actor, id) => listSeatableTables(contextFor(actor), id),
};
