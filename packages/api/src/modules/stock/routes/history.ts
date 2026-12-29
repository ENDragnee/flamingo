import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { stockMovementPageSchema, stockMovementQuerySchema } from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { validationHook } from "../../../errors";
import { idParam, json, unwrapped } from "../../../http";
import { stockRefusals, stockRouting } from "./shared";

/**
 * The item's history (FEATURE-0906; EPIC-09/D14, D16):
 * `deps.modules?.stock?.history`, on `stock.item.view` in any station in
 * `middleware`; the use case checks the item's own.
 */
export function historyRoutes(deps: ApiDeps) {
  const route = stockRouting(deps);
  const history = () => route.group("history", "Stock histories");

  const movements = createRoute({
    method: "get",
    path: "/stock/items/{id}/movements",
    operationId: "listStockMovements",
    tags: ["stock"],
    summary: "A stock item's movements, newest first, 50 a page, with the balance after each",
    middleware: [route.inAnyStation("stock.item.view")] as const,
    request: { params: idParam, query: stockMovementQuerySchema },
    responses: {
      200: { description: "A page of movements", content: json(stockMovementPageSchema) },
      ...stockRefusals,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook }).openapi(movements, async (c) => {
    const { id } = c.req.valid("param");
    const result = await history().movements(
      c.var.principal,
      id,
      c.req.valid("query"),
      c.req.raw.headers,
    );
    return c.json({ data: unwrapped(result) }, 200);
  });
}
