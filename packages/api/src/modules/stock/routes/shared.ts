import type { ApiDeps } from "../../../deps";
import { errorResponses } from "../../../errors";
import { problem } from "../../../http";
import { requirePermission, requirePermissionInAnyScope } from "../../../middleware/principal";
import type { StockModuleDeps } from "../deps";
import { ApiProblem } from "../../../errors";

/** The stations of the two scoped permissions (EPIC-09/D10). */
const STATIONS = ["bar", "kitchen"] as const;

/**
 * What every stock route file shares (EPIC-09/D16): its lane's group, or
 * `unavailable` while the app leaves it out, and the permission checks,
 * each listed in a route's `middleware` before `idempotent` and before the
 * query or body is read (D10).
 */
export function stockRouting(deps: ApiDeps) {
  return {
    group<K extends keyof StockModuleDeps>(key: K, what: string): NonNullable<StockModuleDeps[K]> {
      const group = deps.modules?.stock?.[key];
      if (!group) throw new ApiProblem("unavailable", `${what} are not configured`);
      return group;
    },
    /** A scoped permission in either station; the use case checks the item's own. */
    inAnyStation: (permission: "stock.item.view" | "stock.waste.record") =>
      requirePermissionInAnyScope(deps.guard, permission, STATIONS),
    permission: (
      permission:
        | "stock.delivery.receive"
        | "stock.count.record"
        | "stock.item.manage"
        | "stock.recipe.manage"
        | "menu.item.view",
    ) => requirePermission(deps.guard, permission),
  };
}

/** The refusals every stock route may answer (D15). */
export const stockRefusals = {
  403: problem("Not allowed, out of the item's station, or stock is switched off"),
  404: problem("No such stock item or serve"),
  422: problem("Some fields are not valid"),
  ...errorResponses,
};
