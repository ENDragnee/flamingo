import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  dataEnvelope,
  effectiveFlagSchema,
  featureFlagKeyEnum,
  featureFlagSchema,
  updateFeatureFlagSchema,
} from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { requirePermission, requirePrincipal } from "../../../middleware/principal";

export function featureFlagRoutes(deps: ApiDeps) {
  const flags = () => {
    if (!deps.modules?.settings?.featureFlags) {
      throw new ApiProblem("unavailable", "Feature flags are not configured");
    }
    return deps.modules.settings.featureFlags;
  };
  const manage = requirePermission(deps.guard, "settings.feature-flag.manage");

  const getEffectiveFlags = createRoute({
    method: "get",
    path: "/feature-flags/effective",
    operationId: "getEffectiveFeatureFlags",
    tags: ["feature-flags"],
    summary: "The feature flags as they apply to the signed-in staff member",
    middleware: [requirePrincipal(deps.guard)] as const,
    responses: {
      200: {
        description: "Every declared flag, on or off for the caller",
        content: { "application/json": { schema: dataEnvelope(z.array(effectiveFlagSchema)) } },
      },
      ...errorResponses,
    },
  });

  const listFlags = createRoute({
    method: "get",
    path: "/feature-flags",
    operationId: "listFeatureFlags",
    tags: ["feature-flags"],
    summary: "Every declared flag with its stored settings",
    middleware: [manage] as const,
    responses: {
      200: {
        description: "Every declared flag",
        content: { "application/json": { schema: dataEnvelope(z.array(featureFlagSchema)) } },
      },
      ...errorResponses,
    },
  });

  const updateFlag = createRoute({
    method: "put",
    path: "/feature-flags/{key}",
    operationId: "updateFeatureFlag",
    tags: ["feature-flags"],
    summary: "Replace a flag's settings and targets",
    middleware: [manage] as const,
    request: {
      params: z.object({ key: featureFlagKeyEnum }),
      body: {
        required: true,
        content: { "application/json": { schema: updateFeatureFlagSchema } },
      },
    },
    responses: {
      200: {
        description: "The flag as stored",
        content: { "application/json": { schema: dataEnvelope(featureFlagSchema) } },
      },
      ...errorResponses,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(getEffectiveFlags, async (c) =>
      c.json({ data: await flags().effective(c.var.principal) }, 200),
    )
    .openapi(listFlags, async (c) => c.json({ data: await flags().list(c.var.principal) }, 200))
    .openapi(updateFlag, async (c) => {
      const result = await flags().update(
        c.var.principal,
        c.req.valid("param").key,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      if (!result.ok) {
        const { code, message, fields } = result.error;
        throw new ApiProblem(code, message, fields && { fields });
      }
      return c.json({ data: result.value }, 200);
    });
}
