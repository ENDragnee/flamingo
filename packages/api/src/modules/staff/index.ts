import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../../deps";
import { validationHook } from "../../errors";
import { roleRoutes } from "./routes/roles";
import { staffRoutes } from "./routes/staff";

export type { StaffAccountDeps, RoleDeps, StaffModuleDeps } from "./deps";

/** The staff module's `/api/v1` routes: staff accounts and roles (EPIC-11/D4). */
export function staffModule(deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook })
    .route("/", staffRoutes(deps))
    .route("/", roleRoutes(deps));
}
