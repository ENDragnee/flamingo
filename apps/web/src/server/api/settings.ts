import type { SettingsModuleDeps } from "@waldo/api";
import { listFeatureFlags, updateFeatureFlag } from "@waldo/core/settings";
import { contextFor } from "@/server/context";
import { defaultFor, effectiveFlags } from "@/server/feature-flags";

/** The settings module's use cases for `@waldo/api` (EPIC-11/D5). */
export const settings: SettingsModuleDeps = {
  featureFlags: {
    effective: (actor) => effectiveFlags({ userId: actor.id, roles: [actor.role] }),
    list: async (actor) => listFeatureFlags(contextFor(actor), defaultFor),
    update: (actor, key, input, headers) =>
      updateFeatureFlag(contextFor(actor, headers), defaultFor, key, input),
  },
};
