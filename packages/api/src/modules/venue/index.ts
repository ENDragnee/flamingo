import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../../deps";
import { validationHook } from "../../errors";
import { qrCodeRoutes } from "./routes/qr-codes";
import { venueRoutes } from "./routes/venue";

export type { VenueModuleDeps, VenueQrCodeDeps } from "./deps";

/**
 * The venue module's `/api/v1` routes: sections, tables and waiter
 * assignment (EPIC-11/D4), and the tables' QR codes (FEATURE-0806), mounted
 * first so `/venue/tables/qr-codes` is never read as a table's id.
 */
export function venueModule(deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook })
    .route("/", qrCodeRoutes(deps))
    .route("/", venueRoutes(deps));
}
