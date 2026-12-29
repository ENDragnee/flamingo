import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  countStockSchema,
  receiveStockSchema,
  stockItemSchema,
  wasteStockSchema,
} from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { validationHook } from "../../../errors";
import { body, idParam, json, problem, unwrapped } from "../../../http";
import { idempotencyHeaders, idempotent } from "../../../middleware/idempotency";
import { stockRefusals, stockRouting } from "./shared";

/**
 * Deliveries, waste and counts (FEATURE-0905; EPIC-09/D13, D16):
 * `deps.modules?.stock?.movements`. Each lists its permission in
 * `middleware` before `idempotent` and before the body is read: waste in
 * any station (the use case checks the item's), receive and count
 * admin's. Each accepts an `Idempotency-Key` and answers the item.
 */
export function movementRoutes(deps: ApiDeps) {
  const route = stockRouting(deps);
  const movements = () => route.group("movements", "Deliveries, waste and counts");
  const conflict = problem(
    "The item is archived (`details.reason`: archived), or it moved since the count started (moved_since_read, with `details.onHand`)",
  );
  const receive = createRoute({
    method: "post",
    path: "/stock/items/{id}/receipts",
    operationId: "receiveStock",
    tags: ["stock"],
    summary: "Record a delivery, in packs or units",
    middleware: [route.permission("stock.delivery.receive"), idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders, ...body(receiveStockSchema) },
    responses: {
      201: { description: "The item after the delivery", content: json(stockItemSchema) },
      409: conflict,
      ...stockRefusals,
    },
  });
  const waste = createRoute({
    method: "post",
    path: "/stock/items/{id}/waste",
    operationId: "wasteStock",
    tags: ["stock"],
    summary: "Log waste of the station's stock, with why",
    middleware: [route.inAnyStation("stock.waste.record"), idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders, ...body(wasteStockSchema) },
    responses: {
      201: { description: "The item after the waste", content: json(stockItemSchema) },
      409: conflict,
      ...stockRefusals,
    },
  });
  const count = createRoute({
    method: "post",
    path: "/stock/items/{id}/counts",
    operationId: "countStock",
    tags: ["stock"],
    summary: "Record a count; a difference needs a reason",
    middleware: [route.permission("stock.count.record"), idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders, ...body(countStockSchema) },
    responses: {
      201: { description: "The item after the count", content: json(stockItemSchema) },
      409: conflict,
      ...stockRefusals,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(receive, async (c) => {
      const { id } = c.req.valid("param");
      const result = await movements().receive(
        c.var.principal,
        id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 201);
    })
    .openapi(waste, async (c) => {
      const { id } = c.req.valid("param");
      const result = await movements().waste(
        c.var.principal,
        id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 201);
    })
    .openapi(count, async (c) => {
      const { id } = c.req.valid("param");
      const result = await movements().count(
        c.var.principal,
        id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 201);
    });
}
