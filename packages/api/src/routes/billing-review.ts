import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  paymentReviewEntrySchema,
  paymentSettingsSchema,
  updatePaymentSettingsSchema,
} from "@waldo/contracts";
import type { ApiDeps } from "../deps";
import { errorResponses, validationHook } from "../errors";
import { idempotencyHeaders, idempotent } from "../middleware/idempotency";
import { requirePermission } from "../middleware/principal";
import { billingOf } from "./billing-shared";
import { body, idParam, json, problem } from "./service-shared";
import { unwrapped } from "./staff";

/**
 * Admin's side of payments (FEATURE-0410): the review list of manual
 * payments and overpayments (EPIC-04/D10, `billing.payment.review`) and
 * the payment settings, the discount limit and the provider of each method
 * (D12, `settings.payments.manage`).
 */
export function paymentAdminRoutes(deps: ApiDeps) {
  const billing = billingOf(deps);
  const reviewer = requirePermission(deps.guard, "billing.payment.review");
  const manager = requirePermission(deps.guard, "settings.payments.manage");

  const listReview = createRoute({
    method: "get",
    path: "/payments/review",
    operationId: "listPaymentReview",
    tags: ["billing"],
    summary: "Manual payments and overpayments not yet reviewed, oldest first",
    middleware: [reviewer] as const,
    responses: {
      200: { description: "The review list", content: json(z.array(paymentReviewEntrySchema)) },
      403: problem("Not allowed"),
      ...errorResponses,
    },
  });
  const markReviewed = createRoute({
    method: "post",
    path: "/payments/{id}/review",
    operationId: "markPaymentReviewed",
    tags: ["billing"],
    summary: "Mark a manual payment or an overpayment reviewed",
    middleware: [reviewer, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders },
    responses: {
      200: { description: "The reviewed payment", content: json(paymentReviewEntrySchema) },
      403: problem("Not allowed"),
      404: problem("No such payment on the review list"),
      409: problem("The payment was already reviewed"),
      ...errorResponses,
    },
  });
  const getSettings = createRoute({
    method: "get",
    path: "/settings/payments",
    operationId: "getPaymentSettings",
    tags: ["billing"],
    summary: "The discount limit and the provider of each mobile method",
    middleware: [manager] as const,
    responses: {
      200: { description: "The payment settings", content: json(paymentSettingsSchema) },
      403: problem("Not allowed"),
      ...errorResponses,
    },
  });
  const updateSettings = createRoute({
    method: "put",
    path: "/settings/payments",
    operationId: "updatePaymentSettings",
    tags: ["billing"],
    summary: "Change the discount limit and the provider of each mobile method",
    middleware: [manager] as const,
    request: body(updatePaymentSettingsSchema),
    responses: {
      200: { description: "The payment settings", content: json(paymentSettingsSchema) },
      403: problem("Not allowed"),
      409: problem("The settings changed since they were read"),
      422: problem("Some fields are not valid, or a provider is switched off"),
      ...errorResponses,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(listReview, async (c) => {
      const result = await billing().listPaymentReview(c.var.principal);
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(markReviewed, async (c) => {
      const result = await billing().markPaymentReviewed(
        c.var.principal,
        c.req.valid("param").id,
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(getSettings, async (c) => {
      const result = await billing().getPaymentSettings(c.var.principal);
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(updateSettings, async (c) => {
      const result = await billing().updatePaymentSettings(
        c.var.principal,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    });
}
