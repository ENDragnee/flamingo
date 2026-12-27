import { dataEnvelope, healthSchema } from "@waldo/contracts";
import { errorResponses } from "../errors";
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../deps";

const getHealth = createRoute({
  method: "get",
  path: "/health",
  operationId: "getHealth",
  tags: ["system"],
  summary: "Check that the API is up",
  responses: {
    200: {
      description: "The API is up",
      content: { "application/json": { schema: dataEnvelope(healthSchema) } },
    },
    ...errorResponses,
  },
});

export function healthRoutes(deps: ApiDeps) {
  return new OpenAPIHono().openapi(getHealth, (c) =>
    c.json({ data: { status: "ok" as const, time: deps.clock.now().toISOString() } }, 200),
  );
}
