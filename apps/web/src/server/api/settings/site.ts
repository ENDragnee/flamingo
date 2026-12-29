import type { SiteSettingsDeps } from "@waldo/api";
import { getSiteSettings, updateSiteSettings } from "@waldo/core/settings";
import { contextFor } from "@/server/context";

/**
 * The public site's facts and the per-phone limit, read and saved
 * (FEATURE-0805; EPIC-08/D17), wired from `@waldo/core/settings`. The
 * update clears `{ kind: "site" }` once it has committed, through
 * `appCache`, which expires the public pages' `site` tag.
 */
export const site: SiteSettingsDeps = {
  get: (actor, headers) => getSiteSettings(contextFor(actor, headers)),
  update: (actor, input, headers) => updateSiteSettings(contextFor(actor, headers), input),
};
