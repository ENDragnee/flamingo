import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  billPaymentSchema,
  paidBillListQuerySchema,
  paidBillListSchema,
  recordPaymentSchema,
} from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { errorResponses, validationHook } from "../../../errors";
import { body, idParam, json, problem, unwrapped } from "../../../http";
import { idempotencyHeaders, idempotent } from "../../../middleware/idempotency";
import { requirePermission, requirePrincipal } from "../../../middleware/principal";
import { billingOf } from "./shared";

/**
 * Payments on a bill (FEATURE-0402, EPIC-04/D2, D4, D10): the bill's payment
 * view and a payment staff type in. Each use case checks
 * `billing.payment.take` with the owner rule, or `billing.payment.take-any`.
 * The list of paid bills is for `billing.payment.take-any` only; its path is
 * not under `/bills`, where `/bills/{id}` would match it first.
 * Recording accepts an `Idempotency-Key` (D14).
 */
export function paymentRoutes(deps: ApiDeps) {
  const billing = billingOf(deps);
  const signedIn = requirePrincipal(deps.guard);
  const refusals = {
    403: problem("Not allowed: no permission, or not the bill's owner (`details.reason`)"),
    404: problem("No such bill or part"),
    409: problem(
      "Payment is locked (`details.reason`: not_served, nothing_served, adjustment_pending, closed), a charge waits on the part, the day is not open, or the part was already paid",
    ),
    422: problem("Some fields are not valid"),
    ...errorResponses,
  };
  const view = {
    description: "What the bill owes and how it is being paid",
    content: json(billPaymentSchema),
  };

  const getPayment = createRoute({
    method: "get",
    path: "/bills/{id}/payment",
    operationId: "getBillPayment",
    tags: ["billing"],
    summary: "The bill's totals, lock and parts; an unlocked bill gets its whole part",
    middleware: [signedIn] as const,
    request: { params: idParam },
    responses: { 200: view, ...refusals },
  });
  const listPaid = createRoute({
    method: "get",
    path: "/paid-bills",
    operationId: "listPaidBills",
    tags: ["billing"],
    summary: "Paid bills of every day, last paid first, by number, table, tab or reference",
    middleware: [requirePermission(deps.guard, "billing.payment.take-any")] as const,
    request: { query: paidBillListQuerySchema },
    responses: {
      200: { description: "One page of paid bills", content: json(paidBillListSchema) },
      403: problem("Not allowed"),
      422: problem("The search is too long, or the cursor is not this list's"),
      ...errorResponses,
    },
  });
  const recordPayment = createRoute({
    method: "post",
    path: "/bill-parts/{id}/payments",
    operationId: "recordPayment",
    tags: ["billing"],
    summary: "Pay one part: cash, card with its POS reference, or a manual entry",
    middleware: [signedIn, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders, ...body(recordPaymentSchema) },
    responses: {
      201: { description: "The bill after the payment", content: json(billPaymentSchema) },
      ...refusals,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(getPayment, async (c) => {
      const result = await billing().getBillPayment(c.var.principal, c.req.valid("param").id);
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(listPaid, async (c) => {
      const result = await billing().listPaidBills(c.var.principal, c.req.valid("query"));
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(recordPayment, async (c) => {
      const result = await billing().recordPayment(
        c.var.principal,
        c.req.valid("param").id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 201);
    });
}
