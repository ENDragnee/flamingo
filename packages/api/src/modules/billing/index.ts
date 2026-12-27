import type { ApiDeps } from "../../deps";
import { billingRoutes } from "../../routes/billing";

export type { BillingModuleDeps } from "./deps";

/**
 * The billing module's `/api/v1` routes: bill payment (EPIC-11/D4). Its routes
 * are still in `src/routes/` until FEATURE-1105 moves them here.
 */
export function billingModule(deps: ApiDeps) {
  return billingRoutes(deps);
}
