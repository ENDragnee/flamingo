import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../../../deps";
import { validationHook } from "../../../errors";

/**
 * Bookings, availability, change, cancel and no-show (FEATURE-0603): `deps.modules?.inn?.bookings`.
 * Its routes are added by that feature.
 */
export function bookingRoutes(_deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook });
}
