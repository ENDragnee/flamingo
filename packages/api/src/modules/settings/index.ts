import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../../deps";
import { validationHook } from "../../errors";
import { featureFlagRoutes } from "./routes/feature-flags";
import { siteRoutes } from "./routes/site";

export type { FeatureFlagDeps, SettingsModuleDeps, SiteSettingsDeps } from "./deps";

/**
 * The settings module's `/api/v1` routes: the feature flags (EPIC-11/D4)
 * and the public site's facts (FEATURE-0805).
 */
export function settingsModule(deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook })
    .route("/", featureFlagRoutes(deps))
    .route("/", siteRoutes(deps));
}
