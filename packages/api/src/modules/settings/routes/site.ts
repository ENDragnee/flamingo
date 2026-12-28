import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { siteSettingsSchema, updateSiteSettingsSchema } from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { body, json, problem, unwrapped } from "../../../http";
import { requirePermission } from "../../../middleware/principal";

/**
 * The public site's facts and the per-phone limit (FEATURE-0805,
 * EPIC-08/D17): `deps.modules?.settings?.site`. Both list
 * `settings.site.manage` in `middleware`, before the body is read (D8).
 */
export function siteRoutes(deps: ApiDeps) {
  const site = () => {
    const group = deps.modules?.settings?.site;
    if (!group) throw new ApiProblem("unavailable", "The site settings are not configured");
    return group;
  };
  const manage = requirePermission(deps.guard, "settings.site.manage");
  const settings = {
    description: "The site settings",
    content: json(siteSettingsSchema),
  };

  const get = createRoute({
    method: "get",
    path: "/settings/site",
    operationId: "getSiteSettings",
    tags: ["settings"],
    summary: "The public site's facts and the requests one phone may send a day",
    middleware: [manage] as const,
    responses: {
      200: settings,
      403: problem("Not allowed"),
      ...errorResponses,
    },
  });
  const update = createRoute({
    method: "patch",
    path: "/settings/site",
    operationId: "updateSiteSettings",
    tags: ["settings"],
    summary: "Change the public site's facts or the per-phone limit",
    middleware: [manage] as const,
    request: body(updateSiteSettingsSchema),
    responses: {
      200: settings,
      403: problem("Not allowed"),
      409: problem("Changed since it was loaded"),
      422: problem("Some fields are not valid"),
      ...errorResponses,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(get, async (c) => {
      const result = await site().get(c.var.principal, c.req.raw.headers);
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(update, async (c) => {
      const result = await site().update(c.var.principal, c.req.valid("json"), c.req.raw.headers);
      return c.json({ data: unwrapped(result) }, 200);
    });
}
