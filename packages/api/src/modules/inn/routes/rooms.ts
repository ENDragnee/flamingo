import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../../../deps";
import { validationHook } from "../../../errors";

/**
 * Room types, rooms and the inn settings (FEATURE-0602): `deps.modules?.inn?.rooms`.
 * Its routes are added by that feature.
 */
export function roomRoutes(_deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook });
}
