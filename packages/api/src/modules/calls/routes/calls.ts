import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { dataEnvelope, errorBodySchema, tableCallSchema } from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { unwrapped } from "../../../http";
import { idempotencyHeaders, idempotent } from "../../../middleware/idempotency";
import { requirePermission } from "../../../middleware/principal";

const json = <T extends z.ZodType>(schema: T) => ({
  "application/json": { schema: dataEnvelope(schema) },
});
const problem = (description: string) => ({
  description,
  content: { "application/json": { schema: errorBodySchema } },
});

/** The calls list and attending a call (FEATURE-0307 tasks 7.3 and 7.4, EPIC-03/D7). */
export function callRoutes(deps: ApiDeps) {
  const calls = () => {
    if (!deps.modules?.calls) throw new ApiProblem("unavailable", "Guest calls are not configured");
    return deps.modules.calls;
  };
  const attendPermission = requirePermission(deps.guard, "service.call.attend");

  const list = createRoute({
    method: "get",
    path: "/calls",
    operationId: "listCalls",
    tags: ["calls"],
    summary: "Every open guest call, oldest first, for every signed-in waiter",
    middleware: [attendPermission] as const,
    responses: {
      200: { description: "Open calls", content: json(z.array(tableCallSchema)) },
      403: problem("Not allowed"),
      ...errorResponses,
    },
  });
  const attend = createRoute({
    method: "post",
    path: "/calls/{id}/attend",
    operationId: "attendCall",
    tags: ["calls"],
    summary: "Attend a call: it closes for every waiter, then the screen opens the table",
    middleware: [attendPermission, idempotent(deps)] as const,
    request: { params: z.object({ id: z.string().min(1) }), headers: idempotencyHeaders },
    responses: {
      200: { description: "The call, now attended", content: json(tableCallSchema) },
      403: problem("Not allowed"),
      404: problem("No such call"),
      409: problem("Another waiter already attended it"),
      422: problem("The Idempotency-Key is not valid or was used for another request"),
      ...errorResponses,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(list, async (c) => c.json({ data: await calls().list(c.var.principal) }, 200))
    .openapi(attend, async (c) => {
      const { id } = c.req.valid("param");
      const result = await calls().attend(c.var.principal, id, c.req.raw.headers);
      return c.json({ data: unwrapped(result) }, 200);
    });
}
