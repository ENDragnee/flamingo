import type { InnHousekeepingDeps } from "@waldo/api";
import { changeRoomStatus, housekeepingBoard } from "@waldo/core/inn";
import { contextFor } from "@/server/context";

/** Room status changes and the housekeeping board (FEATURE-0607, EPIC-06/D20). */
export const housekeeping: InnHousekeepingDeps = {
  changeStatus: (actor, roomId, input, headers) =>
    changeRoomStatus(contextFor(actor, headers), roomId, input),
  board: (actor) => housekeepingBoard(contextFor(actor)),
};
