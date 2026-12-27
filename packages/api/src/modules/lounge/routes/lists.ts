import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../../../deps";
import { validationHook } from "../../../errors";

/**
 * The Reservations list and the table board (FEATURE-0505): `deps.modules?.lounge?.lists`.
 * Its routes are added by that feature.
 */
export function listRoutes(_deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook });
}
