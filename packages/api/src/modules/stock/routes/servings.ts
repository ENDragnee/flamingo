import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { servingsLeftSchema } from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { validationHook } from "../../../errors";
import { json, unwrapped } from "../../../http";
import { stockRefusals, stockRouting } from "./shared";

/**
 * Servings left (FEATURE-0904; EPIC-09/D4, D16):
 * `deps.modules?.stock?.servings`, on the menu's own `menu.item.view`, so
 * waiters and the cashier read it with no stock permission. Uncached (D20).
 */
export function servingsRoutes(deps: ApiDeps) {
  const route = stockRouting(deps);
  const servings = () => route.group("servings", "Servings left");

  const read = createRoute({
    method: "get",
    path: "/stock/servings-left",
    operationId: "getServingsLeft",
    tags: ["stock"],
    summary: "Servings left of every tracked serve on the menu",
    middleware: [route.permission("menu.item.view")] as const,
    responses: {
      200: { description: "Servings left, or tracking off", content: json(servingsLeftSchema) },
      ...stockRefusals,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook }).openapi(read, async (c) => {
    const result = await servings().servingsLeft(c.var.principal, c.req.raw.headers);
    c.header("cache-control", "no-store");
    return c.json({ data: unwrapped(result) }, 200);
  });
}
