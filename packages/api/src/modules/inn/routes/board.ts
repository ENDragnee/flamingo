import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../../../deps";
import { validationHook } from "../../../errors";

/**
 * The room board and the booking lists (FEATURE-0608): `deps.modules?.inn?.board`.
 * Its routes are added by that feature.
 */
export function boardRoutes(_deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook });
}
