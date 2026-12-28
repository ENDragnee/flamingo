import type { InnStayDeps } from "@waldo/api";
import { changeDeparture, checkIn, checkInRooms, checkOut, moveRoom } from "@waldo/core/inn";
import { contextFor } from "@/server/context";

/**
 * Check-in, check-out, departure and moves (FEATURE-0604; EPIC-06/D11, D13
 * to D15), from `@waldo/core/inn`.
 */
export const stays: InnStayDeps = {
  checkIn: (actor, id, input, headers) => checkIn(contextFor(actor, headers), id, input),
  checkInRooms: (actor, id) => checkInRooms(contextFor(actor), id),
  checkOut: (actor, id, input, headers) => checkOut(contextFor(actor, headers), id, input),
  changeDeparture: (actor, id, input, headers) =>
    changeDeparture(contextFor(actor, headers), id, input),
  move: (actor, id, input, headers) => moveRoom(contextFor(actor, headers), id, input),
};
