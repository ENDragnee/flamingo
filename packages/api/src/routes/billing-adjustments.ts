import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { applyAdjustmentSchema, billPaymentSchema } from "@waldo/contracts";
import type { ApiDeps } from "../deps";
import { errorResponses, validationHook } from "../errors";
import { idempotencyHeaders, idempotent } from "../middleware/idempotency";
import { requirePermission, requirePrincipal } from "../middleware/principal";
import { billingOf } from "./billing-shared";
import { body, idParam, json, problem } from "./service-shared";
import { unwrapped } from "./staff";

/**
 * Discounts and comps (FEATURE-0404, EPIC-04/D5): apply, admin's approve
 * and decline above the limit, and remove. The use cases check
 * `billing.adjustment.apply` with the payment row rule, or
 * `billing.adjustment.approve`. Each accepts an `Idempotency-Key` (D14).
 */
export function adjustmentRoutes(deps: ApiDeps) {
  const billing = billingOf(deps);
  const signedIn = requirePrincipal(deps.guard);
  const approver = requirePermission(deps.guard, "billing.adjustment.approve");
  const view = {
    description: "The bill with its adjustments and totals",
    content: json(billPaymentSchema),
  };
  const refusals = {
    403: problem("Not allowed: no permission, or not the bill's owner (`details.reason`)"),
    404: problem("No such bill or adjustment"),
    409: problem(
      "The bill is closed, a part is paid (`bill_paying`), a charge waits (`charge_pending`), the item already has an adjustment (`line_adjusted`), or it was already decided",
    ),
    422: problem("Some fields are not valid"),
    ...errorResponses,
  };

  const apply = createRoute({
    method: "post",
    path: "/bills/{id}/adjustments",
    operationId: "applyAdjustment",
    tags: ["billing"],
    summary: "Apply a discount or comp with a reason; above the limit it waits for admin",
    middleware: [signedIn, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders, ...body(applyAdjustmentSchema) },
    responses: { 201: view, ...refusals },
  });
  const approve = createRoute({
    method: "post",
    path: "/adjustments/{id}/approve",
    operationId: "approveAdjustment",
    tags: ["billing"],
    summary: "Approve an adjustment waiting for admin",
    middleware: [approver, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders },
    responses: { 200: view, ...refusals },
  });
  const decline = createRoute({
    method: "post",
    path: "/adjustments/{id}/decline",
    operationId: "declineAdjustment",
    tags: ["billing"],
    summary: "Decline an adjustment waiting for admin",
    middleware: [approver, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders },
    responses: { 200: view, ...refusals },
  });
  const remove = createRoute({
    method: "delete",
    path: "/adjustments/{id}",
    operationId: "removeAdjustment",
    tags: ["billing"],
    summary: "Remove an adjustment, or withdraw one waiting for admin",
    middleware: [signedIn, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders },
    responses: { 200: view, ...refusals },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(apply, async (c) => {
      const result = await billing().applyAdjustment(
        c.var.principal,
        c.req.valid("param").id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 201);
    })
    .openapi(approve, async (c) => {
      const { id } = c.req.valid("param");
      const result = await billing().decideAdjustment(
        c.var.principal,
        id,
        "approve",
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(decline, async (c) => {
      const { id } = c.req.valid("param");
      const result = await billing().decideAdjustment(
        c.var.principal,
        id,
        "decline",
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(remove, async (c) => {
      const result = await billing().removeAdjustment(
        c.var.principal,
        c.req.valid("param").id,
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    });
}
