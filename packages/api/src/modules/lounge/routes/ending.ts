import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../../../deps";
import { validationHook } from "../../../errors";

/**
 * Cancel, no-show and "Left without ordering" (FEATURE-0504): `deps.modules?.lounge?.ending`.
 * Its routes are added by that feature.
 */
export function endingRoutes(_deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook });
}
