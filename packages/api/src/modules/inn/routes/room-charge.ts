import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../../../deps";
import { validationHook } from "../../../errors";

/**
 * Charge to room and the chargeable rooms (FEATURE-0606): `deps.modules?.inn?.roomCharge`.
 * Its routes (`GET /inn/rooms/chargeable`, `POST /bill-parts/{id}/room-charge`) are added by that feature.
 */
export function roomChargeRoutes(_deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook });
}
