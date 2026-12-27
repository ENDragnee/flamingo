import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../../deps";
import { validationHook } from "../../errors";
import { staffRoutes } from "../../routes/staff";
import { roleRoutes } from "../../routes/roles";

export type { StaffAccountDeps, RoleDeps, StaffModuleDeps } from "./deps";

/**
 * The staff module's `/api/v1` routes: staff accounts and roles (EPIC-11/D4). Its routes
 * are still in `src/routes/` until FEATURE-1102 moves them here.
 */
export function staffModule(deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook })
    .route("/", staffRoutes(deps))
    .route("/", roleRoutes(deps));
}
