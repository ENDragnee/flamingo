import type { InnModuleDeps } from "@waldo/api";
import { board } from "@/server/api/inn/board";
import { bookings } from "@/server/api/inn/bookings";
import { folio } from "@/server/api/inn/folio";
import { housekeeping } from "@/server/api/inn/housekeeping";
import { roomCharge } from "@/server/api/inn/room-charge";
import { rooms } from "@/server/api/inn/rooms";
import { stays } from "@/server/api/inn/stays";

/**
 * The inn module's use cases for `@waldo/api` (EPIC-06/D1, EPIC-11/D5), one
 * group per feature, each wired in its own file in `inn/`. A group that is
 * still `undefined` answers `unavailable`.
 */
export const inn: InnModuleDeps = {
  rooms,
  bookings,
  stays,
  folio,
  roomCharge,
  housekeeping,
  board,
};
