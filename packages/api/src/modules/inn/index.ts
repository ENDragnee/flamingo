import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../../deps";
import { validationHook } from "../../errors";
import { boardRoutes } from "./routes/board";
import { bookingRoutes } from "./routes/bookings";
import { folioRoutes } from "./routes/folio";
import { housekeepingRoutes } from "./routes/housekeeping";
import { roomChargeRoutes } from "./routes/room-charge";
import { roomRoutes } from "./routes/rooms";
import { stayRoutes } from "./routes/stays";

export type {
  InnBoardDeps,
  InnBookingDeps,
  InnFolioDeps,
  InnHousekeepingDeps,
  InnModuleDeps,
  InnRoomChargeDeps,
  InnRoomDeps,
  InnStayDeps,
} from "./deps";

/**
 * The inn module's `/api/v1` routes (EPIC-06/D1), one file per feature, under
 * `/inn/` except charge to room (D19). Mounted in this order: charge to room
 * first (its `/inn/rooms/chargeable` before any `/inn/rooms/{id}`), then
 * rooms, bookings, stays, the folio, housekeeping and the board.
 */
export function innModule(deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook })
    .route("/", roomChargeRoutes(deps))
    .route("/", roomRoutes(deps))
    .route("/", bookingRoutes(deps))
    .route("/", stayRoutes(deps))
    .route("/", folioRoutes(deps))
    .route("/", housekeepingRoutes(deps))
    .route("/", boardRoutes(deps));
}
