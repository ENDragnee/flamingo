import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../../deps";
import { validationHook } from "../../errors";
import { featureFlagRoutes } from "./routes/feature-flags";

export type { FeatureFlagDeps, SettingsModuleDeps } from "./deps";

/** The settings module's `/api/v1` routes: the feature flags (EPIC-11/D4). */
export function settingsModule(deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook }).route("/", featureFlagRoutes(deps));
}
