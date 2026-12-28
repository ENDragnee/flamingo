import type { ApiDeps } from "../../../deps";
import { ApiProblem } from "../../../errors";

/** The table service use cases (EPIC-03), or `unavailable` when the app passed none. */
export function serviceOf(deps: ApiDeps) {
  return () => {
    if (!deps.modules?.service) {
      throw new ApiProblem("unavailable", "Table service is not configured");
    }
    return deps.modules.service;
  };
}
