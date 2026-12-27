import type { InnBoardDeps } from "@waldo/api";
import { listBookings, roomBoard } from "@waldo/core/inn";
import { contextFor } from "@/server/context";

/** The room board and the booking lists (FEATURE-0608, EPIC-06/D21). */
export const board: InnBoardDeps = {
  board: (actor) => roomBoard(contextFor(actor)),
  list: (actor, query) => listBookings(contextFor(actor), query),
};
