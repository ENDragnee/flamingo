import type { ApiDeps } from "../../../deps";
import { ApiProblem } from "../../../errors";

/** The bill payment use cases (EPIC-04), or `unavailable` when the app passed none. */
export function billingOf(deps: ApiDeps) {
  return () => {
    if (!deps.modules?.billing)
      throw new ApiProblem("unavailable", "Bill payment is not configured");
    return deps.modules.billing;
  };
}
