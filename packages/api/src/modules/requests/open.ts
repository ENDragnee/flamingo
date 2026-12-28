import type { FeatureFlagKey } from "@waldo/contracts";
import { REQUEST_MESSAGES } from "@waldo/contracts";
import { createMiddleware } from "hono/factory";
import type { ApiDeps } from "../../deps";
import { ApiProblem } from "../../errors";

/**
 * Refuses a guest's request while online requests are closed (EPIC-08/D7):
 * the `requests` flag, and the inn's or the lounge's for its form, each as
 * a guest sees it (`ApiDeps.guestFlag`). 403 `forbidden` with
 * `details.reason = "module-off"` and "Online requests are closed. Please
 * call Flamingo on {sitePhone}.", before the body is read (D6).
 */
export function requestsOpen(deps: ApiDeps, module?: Extract<FeatureFlagKey, "inn" | "lounge">) {
  const flags: FeatureFlagKey[] = module ? ["requests", module] : ["requests"];
  return createMiddleware(async (c, next) => {
    const guestFlag = deps.guestFlag;
    if (!guestFlag) throw new ApiProblem("unavailable", "Feature flags are not configured");
    const open = await Promise.all(flags.map((key) => guestFlag(key)));
    if (!open.every(Boolean)) {
      const guest = deps.modules?.requests?.guest;
      const message = guest ? await guest.closedMessage() : REQUEST_MESSAGES.closedNoPhone;
      throw new ApiProblem("forbidden", message, { reason: "module-off" });
    }
    await next();
  });
}
