import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../../../deps";
import { validationHook } from "../../../errors";

/**
 * Room status changes and the housekeeping board (FEATURE-0607): `deps.modules?.inn?.housekeeping`.
 * Its routes are added by that feature.
 */
export function housekeepingRoutes(_deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook });
}
