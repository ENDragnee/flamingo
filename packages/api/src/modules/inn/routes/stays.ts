import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../../../deps";
import { validationHook } from "../../../errors";

/**
 * Check-in, check-out, departure and moves (FEATURE-0604): `deps.modules?.inn?.stays`.
 * Its routes are added by that feature.
 */
export function stayRoutes(_deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook });
}
