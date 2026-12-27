import type { ApiDeps } from "../../deps";
import { serviceRoutes } from "../../routes/service";

export type { ServiceModuleDeps } from "./deps";

/**
 * The service module's `/api/v1` routes: table service (EPIC-11/D4). Its routes
 * are still in `src/routes/` until FEATURE-1104 moves them here.
 */
export function serviceModule(deps: ApiDeps) {
  return serviceRoutes(deps);
}
