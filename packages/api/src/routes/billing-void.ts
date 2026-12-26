import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { billPaymentSchema, voidBillSchema } from "@waldo/contracts";
import type { ApiDeps } from "../deps";
import { errorResponses, validationHook } from "../errors";
import { idempotencyHeaders, idempotent } from "../middleware/idempotency";
import { requirePermission } from "../middleware/principal";
import { billingOf } from "./billing-shared";
import { body, idParam, json, problem } from "./service-shared";
import { unwrapped } from "./staff";

/** Void a bill (FEATURE-0405, EPIC-04/D6): admin only, with a reason and an `Idempotency-Key`. */
export function voidRoutes(deps: ApiDeps) {
  const billing = billingOf(deps);
  const voidBill = createRoute({
    method: "post",
    path: "/bills/{id}/void",
    operationId: "voidBill",
    tags: ["billing"],
    summary: "Void an open bill with no payments, giving a reason",
    middleware: [requirePermission(deps.guard, "billing.bill.void"), idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders, ...body(voidBillSchema) },
    responses: {
      200: { description: "The voided bill", content: json(billPaymentSchema) },
      403: problem("Not allowed"),
      404: problem("No such bill"),
      409: problem(
        "The bill is closed, has a payment (`bill_has_payments`) or a waiting charge (`charge_pending`)",
      ),
      422: problem("Some fields are not valid"),
      ...errorResponses,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook }).openapi(voidBill, async (c) => {
    const result = await billing().voidBill(
      c.var.principal,
      c.req.valid("param").id,
      c.req.valid("json"),
      c.req.raw.headers,
    );
    return c.json({ data: unwrapped(result) }, 200);
  });
}
