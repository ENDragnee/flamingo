import type { ApiDeps } from "../../deps";
import { venueRoutes } from "../../routes/venue";

export type { VenueModuleDeps } from "./deps";

/**
 * The venue module's `/api/v1` routes: sections, tables and waiter assignment (EPIC-11/D4). Its routes
 * are still in `src/routes/` until FEATURE-1103 moves them here.
 */
export function venueModule(deps: ApiDeps) {
  return venueRoutes(deps);
}
