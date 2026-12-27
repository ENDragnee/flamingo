import type { ApiDeps } from "../../deps";
import { menuRoutes } from "./routes/menu";

export type { MenuModuleDeps } from "./deps";

/** The menu module's `/api/v1` routes: the menu catalog (EPIC-11/D4). */
export function menuModule(deps: ApiDeps) {
  return menuRoutes(deps);
}
