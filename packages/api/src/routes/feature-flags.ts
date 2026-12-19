import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { dataEnvelope, effectiveFlagSchema } from "@waldo/contracts";
import type { ApiDeps } from "../deps";
import { ApiProblem, errorResponses } from "../errors";

const getEffectiveFlags = createRoute({
  method: "get",
  path: "/feature-flags/effective",
  operationId: "getEffectiveFeatureFlags",
  tags: ["feature-flags"],
  summary: "The feature flags as they apply to the signed-in staff member",
  responses: {
    200: {
      description: "Every declared flag, on or off for the caller",
      content: { "application/json": { schema: dataEnvelope(z.array(effectiveFlagSchema)) } },
    },
    ...errorResponses,
  },
});

export function featureFlagRoutes(deps: ApiDeps) {
  return new OpenAPIHono().openapi(getEffectiveFlags, async (c) => {
    if (!deps.guard || !deps.featureFlags) {
      throw new ApiProblem("unavailable", "Feature flags are not configured");
    }
    const principal = await deps.guard.requirePrincipal(c.req.raw.headers);
    return c.json({ data: await deps.featureFlags.effective(principal) }, 200);
  });
}
