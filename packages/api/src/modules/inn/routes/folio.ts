import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../../../deps";
import { validationHook } from "../../../errors";

/**
 * The folio, its payments, charges and corrections (FEATURE-0605): `deps.modules?.inn?.folio`.
 * Its routes are added by that feature.
 */
export function folioRoutes(_deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook });
}
