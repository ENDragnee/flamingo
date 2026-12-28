import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { dataEnvelope, errorBodySchema, notificationSchema } from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { unwrapped } from "../../../http";
import { requirePrincipal } from "../../../middleware/principal";

const json = <T extends z.ZodType>(schema: T) => ({
  "application/json": { schema: dataEnvelope(schema) },
});
const problem = (description: string) => ({
  description,
  content: { "application/json": { schema: errorBodySchema } },
});

/**
 * The caller's notification inbox (FEATURE-0307 task 7.1, EPIC-03/D7):
 * rejected rounds, ready tickets and calls on their tables, kept until
 * dismissed. Any signed-in staff member has one, so only sign-in is checked.
 */
export function notificationRoutes(deps: ApiDeps) {
  const notifications = () => {
    if (!deps.modules?.notifications) {
      throw new ApiProblem("unavailable", "Notifications are not configured");
    }
    return deps.modules.notifications;
  };
  const signedIn = requirePrincipal(deps.guard);

  const list = createRoute({
    method: "get",
    path: "/notifications",
    operationId: "listNotifications",
    tags: ["notifications"],
    summary: "The caller's notifications that are not dismissed, newest first",
    middleware: [signedIn] as const,
    responses: {
      200: { description: "The inbox", content: json(z.array(notificationSchema)) },
      ...errorResponses,
    },
  });
  const dismiss = createRoute({
    method: "post",
    path: "/notifications/{id}/dismiss",
    operationId: "dismissNotification",
    tags: ["notifications"],
    summary: "Dismiss one of the caller's notifications",
    middleware: [signedIn] as const,
    request: { params: z.object({ id: z.string().min(1) }) },
    responses: {
      200: { description: "The notification, now dismissed", content: json(notificationSchema) },
      404: problem("No such notification of the caller's"),
      409: problem("Already dismissed"),
      ...errorResponses,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(list, async (c) => c.json({ data: await notifications().list(c.var.principal) }, 200))
    .openapi(dismiss, async (c) => {
      const { id } = c.req.valid("param");
      const result = await notifications().dismiss(c.var.principal, id, c.req.raw.headers);
      return c.json({ data: unwrapped(result) }, 200);
    });
}
