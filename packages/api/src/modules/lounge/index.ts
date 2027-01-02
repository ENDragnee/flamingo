import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../../deps";
import { validationHook } from "../../errors";
import { bookingRoutes } from "./routes/booking";
import { choiceRoutes } from "./routes/choices";
import { endingRoutes } from "./routes/ending";
import { listRoutes } from "./routes/lists";
import { seatingRoutes } from "./routes/seating";

export type {
  LoungeBookingDeps,
  LoungeChoiceDeps,
  LoungeEndingDeps,
  LoungeListDeps,
  LoungeModuleDeps,
  LoungeSeatingDeps,
} from "./deps";

/**
 * The lounge module's `/api/v1` routes (EPIC-05/D1), one file per feature,
 * mounted in this order: the choices (fixed `/reservations/…` paths, so before
 * any `/reservations/{id}`), booking, seating, ending, then the lists.
 */
export function loungeModule(deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook })
    .route("/", choiceRoutes(deps))
    .route("/", bookingRoutes(deps))
    .route("/", seatingRoutes(deps))
    .route("/", endingRoutes(deps))
    .route("/", listRoutes(deps));
}
