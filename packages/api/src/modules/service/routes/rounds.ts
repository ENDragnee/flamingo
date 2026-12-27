import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { addDraftItemSchema, billSchema, updateDraftItemSchema } from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { errorResponses, validationHook } from "../../../errors";
import { body, idParam, json, problem, unwrapped } from "../../../http";
import { idempotencyHeaders, idempotent } from "../../../middleware/idempotency";
import { requirePermission } from "../../../middleware/principal";
import { serviceOf } from "./shared";

const lineParams = z.object({ id: z.string().min(1), itemId: z.string().min(1) });

/**
 * Rounds (FEATURE-0303, EPIC-03/D4): the owner's draft, send to the cashier,
 * and edit of a rejected round. Send accepts an `Idempotency-Key` (D9).
 */
export function roundRoutes(deps: ApiDeps) {
  const service = serviceOf(deps);
  const send = requirePermission(deps.guard, "service.round.send");
  const refusals = {
    403: problem("Not allowed: no permission, or not the bill's owner"),
    404: problem("No such bill, round or line"),
    409: problem(
      "The round was sent and cannot change, an item is sold out or not available, prices changed (`details.prices`), another draft exists, or the record was already handled",
    ),
    422: problem("Some fields are not valid"),
    ...errorResponses,
  };
  const bill = { description: "The bill with its rounds", content: json(billSchema) };

  const addItem = createRoute({
    method: "post",
    path: "/bills/{id}/draft/items",
    operationId: "addDraftItem",
    tags: ["service"],
    summary: "Add a serve of a menu item to the bill's draft round",
    middleware: [send] as const,
    request: { params: idParam, ...body(addDraftItemSchema) },
    responses: { 200: bill, ...refusals },
  });
  const updateItem = createRoute({
    method: "patch",
    path: "/bills/{id}/draft/items/{itemId}",
    operationId: "updateDraftItem",
    tags: ["service"],
    summary: "Change a draft line's quantity or note",
    middleware: [send] as const,
    request: { params: lineParams, ...body(updateDraftItemSchema) },
    responses: { 200: bill, ...refusals },
  });
  const removeItem = createRoute({
    method: "delete",
    path: "/bills/{id}/draft/items/{itemId}",
    operationId: "removeDraftItem",
    tags: ["service"],
    summary: "Remove a draft line; the draft goes with its last line",
    middleware: [send] as const,
    request: { params: lineParams },
    responses: { 200: bill, ...refusals },
  });
  const sendRound = createRoute({
    method: "post",
    path: "/rounds/{id}/send",
    operationId: "sendRound",
    tags: ["service"],
    summary: "Send the draft round to the cashier",
    middleware: [send, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders },
    responses: { 200: bill, ...refusals },
  });
  const editRound = createRoute({
    method: "post",
    path: "/rounds/{id}/edit",
    operationId: "editRejectedRound",
    tags: ["service"],
    summary: "Take a rejected round back to draft to edit and send again",
    middleware: [send] as const,
    request: { params: idParam },
    responses: { 200: bill, ...refusals },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(addItem, async (c) => {
      const result = await service().addDraftItem(
        c.var.principal,
        c.req.valid("param").id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(updateItem, async (c) => {
      const { id, itemId } = c.req.valid("param");
      const result = await service().updateDraftItem(
        c.var.principal,
        id,
        itemId,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(removeItem, async (c) => {
      const { id, itemId } = c.req.valid("param");
      const result = await service().removeDraftItem(
        c.var.principal,
        id,
        itemId,
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(sendRound, async (c) => {
      const result = await service().sendRound(
        c.var.principal,
        c.req.valid("param").id,
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(editRound, async (c) => {
      const result = await service().editRejectedRound(
        c.var.principal,
        c.req.valid("param").id,
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    });
}
