import type { SettingsModuleDeps } from "@waldo/api";
import { listFeatureFlags, updateFeatureFlag } from "@waldo/core/settings";
import { site } from "@/server/api/settings/site";
import { contextFor } from "@/server/context";
import { defaultFor, effectiveFlags } from "@/server/feature-flags";

/**
 * The settings module's use cases for `@waldo/api` (EPIC-11/D5). The public
 * site's settings are wired in `settings/site.ts` (FEATURE-0805).
 */
export const settings: SettingsModuleDeps = {
  featureFlags: {
    effective: (actor) => effectiveFlags({ userId: actor.id, roles: [actor.role] }),
    list: async (actor) => listFeatureFlags(contextFor(actor), defaultFor),
    update: (actor, key, input, headers) =>
      updateFeatureFlag(contextFor(actor, headers), defaultFor, key, input),
  },
  site,
};
