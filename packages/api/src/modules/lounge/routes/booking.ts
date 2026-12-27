import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../../../deps";
import { validationHook } from "../../../errors";

/**
 * Booking, changing and the default length (FEATURE-0502): `deps.modules?.lounge?.booking`.
 * Its routes are added by that feature.
 */
export function bookingRoutes(_deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook });
}
