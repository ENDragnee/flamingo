import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../../deps";
import { validationHook } from "../../errors";
import { bookingRoutes } from "./routes/booking";
import { endingRoutes } from "./routes/ending";
import { listRoutes } from "./routes/lists";
import { seatingRoutes } from "./routes/seating";

export type {
  LoungeBookingDeps,
  LoungeEndingDeps,
  LoungeListDeps,
  LoungeModuleDeps,
  LoungeSeatingDeps,
} from "./deps";

/**
 * The lounge module's `/api/v1` routes (EPIC-05/D1), one file per feature,
 * mounted in this order: booking, seating, ending, then the lists.
 */
export function loungeModule(deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook })
    .route("/", bookingRoutes(deps))
    .route("/", seatingRoutes(deps))
    .route("/", endingRoutes(deps))
    .route("/", listRoutes(deps));
}
