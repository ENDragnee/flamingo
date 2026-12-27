import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { authorizeChargeSchema, chargeSchema, startChargeSchema } from "@waldo/contracts";
import type { ApiDeps } from "../deps";
import { errorResponses, validationHook } from "../errors";
import { idempotencyHeaders, idempotent } from "../middleware/idempotency";
import { requirePrincipal } from "../middleware/principal";
import { billingOf } from "./billing-shared";
import { body, idParam, json, problem } from "./service-shared";
import { unwrapped } from "./staff";

/**
 * Gateway charges (FEATURE-0410, EPIC-04/D8, ARCH-006 §5): start a push
 * charge on a part, poll it while the sheet is open, enter the guest's
 * one-time code, cancel it. A charge counts as paid only once the server has
 * verified it with the provider. Each use case checks `billing.payment.take`
 * with the owner rule, or `billing.payment.take-any`. Writes accept an
 * `Idempotency-Key` (D14).
 */
export function chargeRoutes(deps: ApiDeps) {
  const billing = billingOf(deps);
  const signedIn = requirePrincipal(deps.guard);
  const refusals = {
    403: problem("Not allowed: no permission, or not the bill's owner (`details.reason`)"),
    404: problem("No such part or charge"),
    422: problem("Some fields are not valid"),
    ...errorResponses,
  };
  const charge = { description: "The charge", content: json(chargeSchema) };

  const start = createRoute({
    method: "post",
    path: "/bill-parts/{id}/charges",
    operationId: "startCharge",
    tags: ["billing"],
    summary:
      "Charge one part: a push to the guest's phone, or for a card the provider's card form (no phone)",
    middleware: [signedIn, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders, ...body(startChargeSchema) },
    responses: {
      201: {
        description:
          "The charge: `pending` with what the guest must do (for a card, `redirect` with the form to open), or `failed` with the reason when the provider refused or could not be reached",
        content: json(chargeSchema),
      },
      409: problem(
        "Payment is locked (`details.reason`), a charge already waits on the part (`charge_pending`), the day is not open, or the part was already paid",
      ),
      503: problem(
        "No provider is switched on for the method (`details.reason`: provider_unavailable): record the payment by hand, or a card with its POS reference",
      ),
      ...refusals,
    },
  });
  const get = createRoute({
    method: "get",
    path: "/charges/{id}",
    operationId: "getCharge",
    tags: ["billing"],
    summary: "The charge, checked with its provider when last checked over 3 s ago",
    middleware: [signedIn] as const,
    request: { params: idParam },
    responses: { 200: charge, ...refusals },
  });
  const otp = createRoute({
    method: "post",
    path: "/charges/{id}/otp",
    operationId: "authorizeCharge",
    tags: ["billing"],
    summary: "Enter the one-time code the guest received",
    middleware: [signedIn, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders, ...body(authorizeChargeSchema) },
    responses: {
      200: charge,
      409: problem("The charge is no longer waiting, or takes no code (`details.reason`: no_otp)"),
      503: problem("The provider could not be reached"),
      ...refusals,
    },
  });
  const cancel = createRoute({
    method: "post",
    path: "/charges/{id}/cancel",
    operationId: "cancelCharge",
    tags: ["billing"],
    summary: "Cancel a waiting charge; the part takes another method at once",
    middleware: [signedIn, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders },
    responses: {
      200: charge,
      409: problem("The charge is no longer waiting"),
      ...refusals,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(start, async (c) => {
      const result = await billing().startCharge(
        c.var.principal,
        c.req.valid("param").id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 201);
    })
    .openapi(get, async (c) => {
      const result = await billing().getCharge(c.var.principal, c.req.valid("param").id);
      c.header("cache-control", "no-store");
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(otp, async (c) => {
      const result = await billing().authorizeCharge(
        c.var.principal,
        c.req.valid("param").id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(cancel, async (c) => {
      const result = await billing().cancelCharge(
        c.var.principal,
        c.req.valid("param").id,
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    });
}
