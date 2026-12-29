import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  createStockItemSchema,
  stockItemListQuerySchema,
  stockItemListSchema,
  stockItemSchema,
  stockItemVersionSchema,
  updateStockItemSchema,
} from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { validationHook } from "../../../errors";
import { body, idParam, json, problem, unwrapped } from "../../../http";
import { idempotencyHeaders, idempotent } from "../../../middleware/idempotency";
import { stockRefusals, stockRouting } from "./shared";

/**
 * Stock items (FEATURE-0902; EPIC-09/D12, D14, D16):
 * `deps.modules?.stock?.items`. The reads need `stock.item.view` in any
 * station, the writes `stock.item.manage`, in `middleware` before the query
 * or body is read; the writes accept an `Idempotency-Key`.
 */
export function itemRoutes(deps: ApiDeps) {
  const route = stockRouting(deps);
  const items = () => route.group("items", "Stock items");
  const viewer = route.inAnyStation("stock.item.view");
  const manager = route.permission("stock.item.manage");
  const conflict = problem(
    "The name is taken (`details.reason`: name_taken), the item is in use (in_use), in a recipe (in_recipes) or archived (archived), or it changed since it was loaded",
  );

  const list = createRoute({
    method: "get",
    path: "/stock/items",
    operationId: "listStockItems",
    tags: ["stock"],
    summary: "The stock of the stations the caller may see, low items first",
    middleware: [viewer] as const,
    request: { query: stockItemListQuerySchema },
    responses: {
      200: {
        description: "The items, with the day and how many were never counted",
        content: json(stockItemListSchema),
      },
      ...stockRefusals,
    },
  });
  const getOne = createRoute({
    method: "get",
    path: "/stock/items/{id}",
    operationId: "getStockItem",
    tags: ["stock"],
    summary: "One stock item, in the caller's station",
    middleware: [viewer] as const,
    request: { params: idParam },
    responses: {
      200: { description: "The item", content: json(stockItemSchema) },
      ...stockRefusals,
    },
  });
  const create = createRoute({
    method: "post",
    path: "/stock/items",
    operationId: "createStockItem",
    tags: ["stock"],
    summary: "Add a stock item, with nothing on hand",
    middleware: [manager, idempotent(deps)] as const,
    request: { headers: idempotencyHeaders, ...body(createStockItemSchema) },
    responses: {
      201: { description: "The new item", content: json(stockItemSchema) },
      409: conflict,
      ...stockRefusals,
    },
  });
  const update = createRoute({
    method: "patch",
    path: "/stock/items/{id}",
    operationId: "updateStockItem",
    tags: ["stock"],
    summary: "Edit a stock item's fields",
    middleware: [manager, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders, ...body(updateStockItemSchema) },
    responses: {
      200: { description: "The item as edited", content: json(stockItemSchema) },
      409: conflict,
      ...stockRefusals,
    },
  });
  const archive = createRoute({
    method: "post",
    path: "/stock/items/{id}/archive",
    operationId: "archiveStockItem",
    tags: ["stock"],
    summary: "Archive a stock item no live recipe uses",
    middleware: [manager, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders, ...body(stockItemVersionSchema) },
    responses: {
      200: { description: "The item as archived", content: json(stockItemSchema) },
      409: conflict,
      ...stockRefusals,
    },
  });
  const restore = createRoute({
    method: "post",
    path: "/stock/items/{id}/restore",
    operationId: "restoreStockItem",
    tags: ["stock"],
    summary: "Restore an archived stock item",
    middleware: [manager, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders, ...body(stockItemVersionSchema) },
    responses: {
      200: { description: "The item as restored", content: json(stockItemSchema) },
      409: conflict,
      ...stockRefusals,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(list, async (c) => {
      const result = await items().list(c.var.principal, c.req.valid("query"), c.req.raw.headers);
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(getOne, async (c) => {
      const { id } = c.req.valid("param");
      const result = await items().get(c.var.principal, id, c.req.raw.headers);
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(create, async (c) => {
      const result = await items().create(c.var.principal, c.req.valid("json"), c.req.raw.headers);
      return c.json({ data: unwrapped(result) }, 201);
    })
    .openapi(update, async (c) => {
      const { id } = c.req.valid("param");
      const result = await items().update(
        c.var.principal,
        id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(archive, async (c) => {
      const { id } = c.req.valid("param");
      const result = await items().archive(
        c.var.principal,
        id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(restore, async (c) => {
      const { id } = c.req.valid("param");
      const result = await items().restore(
        c.var.principal,
        id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    });
}
