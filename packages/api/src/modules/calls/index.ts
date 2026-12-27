import type { ApiDeps } from "../../deps";
import { callRoutes } from "../../routes/calls";

export type { CallsModuleDeps } from "./deps";

/**
 * The calls module's `/api/v1` routes: guest calls, staff side (EPIC-11/D4). Its routes
 * are still in `src/routes/` until FEATURE-1104 moves them here.
 */
export function callsModule(deps: ApiDeps) {
  return callRoutes(deps);
}
