import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../../../deps";
import { validationHook } from "../../../errors";

/**
 * Seating and the seatable tables (FEATURE-0503): `deps.modules?.lounge?.seating`.
 * Its routes are added by that feature.
 */
export function seatingRoutes(_deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook });
}
