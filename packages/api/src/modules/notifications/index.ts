import type { ApiDeps } from "../../deps";
import { notificationRoutes } from "../../routes/notifications";

export type { NotificationsModuleDeps } from "./deps";

/**
 * The notifications module's `/api/v1` routes: the caller's own inbox (EPIC-11/D4). Its routes
 * are still in `src/routes/` until FEATURE-1102 moves them here.
 */
export function notificationsModule(deps: ApiDeps) {
  return notificationRoutes(deps);
}
