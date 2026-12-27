import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { billPaymentSchema, splitBillSchema } from "@waldo/contracts";
import type { ApiDeps } from "../deps";
import { errorResponses, validationHook } from "../errors";
import { idempotencyHeaders, idempotent } from "../middleware/idempotency";
import { requirePrincipal } from "../middleware/principal";
import { billingOf } from "./billing-shared";
import { body, idParam, json, problem } from "./service-shared";
import { unwrapped } from "./staff";

/**
 * Split bills (FEATURE-0403, EPIC-04/D3): whole, evenly or by item, which
 * replaces the bill's parts. The use case checks who may take payment on
 * the bill. Accepts an `Idempotency-Key` (D14).
 */
export function splitRoutes(deps: ApiDeps) {
  const billing = billingOf(deps);
  const split = createRoute({
    method: "post",
    path: "/bills/{id}/split",
    operationId: "splitBill",
    tags: ["billing"],
    summary: "Split the bill evenly or by item, or back to one part",
    middleware: [requirePrincipal(deps.guard), idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders, ...body(splitBillSchema) },
    responses: {
      200: { description: "The bill with its new parts", content: json(billPaymentSchema) },
      403: problem("Not allowed: no permission, or not the bill's owner (`details.reason`)"),
      404: problem("No such bill"),
      409: problem(
        "Payment is locked, a part is paid (`bill_paying`) or a charge waits (`charge_pending`)",
      ),
      422: problem(
        "Some fields are not valid, or an item is in no part or in too many (`details.unassigned`, `details.overAssigned`)",
      ),
      ...errorResponses,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook }).openapi(split, async (c) => {
    const result = await billing().splitBill(
      c.var.principal,
      c.req.valid("param").id,
      c.req.valid("json"),
      c.req.raw.headers,
    );
    return c.json({ data: unwrapped(result) }, 200);
  });
}
