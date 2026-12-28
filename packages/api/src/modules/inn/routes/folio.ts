import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  chargeSchema,
  folioPaymentSchema,
  folioSchema,
  reverseFolioLineSchema,
  startFolioChargeSchema,
} from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { body, idParam, json, problem, unwrapped } from "../../../http";
import { idempotencyHeaders, idempotent } from "../../../middleware/idempotency";
import { requirePermission } from "../../../middleware/principal";

const lineParams = z.object({ id: z.string().min(1), lineId: z.string().min(1) });

/**
 * The folio, its payments, charges and corrections (FEATURE-0605; EPIC-06/D16
 * to D18): `deps.modules?.inn?.folio`. Each needs `inn.folio.manage`.
 * Payments, charge starts and reversals accept an `Idempotency-Key` (D23),
 * so a retry over weak Wi-Fi records one payment. Polling, the code and
 * cancel of a folio charge stay on `/charges/{id}` (EPIC-04/D8).
 */
export function folioRoutes(deps: ApiDeps) {
  const folio = () => {
    const group = deps.modules?.inn?.folio;
    if (!group) throw new ApiProblem("unavailable", "The folio is not configured");
    return group;
  };
  const manage = requirePermission(deps.guard, "inn.folio.manage");
  const view = { description: "The folio, its lines and balance", content: json(folioSchema) };
  const refusals = {
    403: problem("Not allowed, or the inn is switched off"),
    404: problem("No such booking, folio or line, or the booking has no folio yet"),
    422: problem("Some fields are not valid"),
    ...errorResponses,
  };

  const get = createRoute({
    method: "get",
    path: "/inn/bookings/{id}/folio",
    operationId: "getFolio",
    tags: ["inn"],
    summary: "A booking's folio: its lines in the order posted, the balance and any waiting charge",
    middleware: [manage] as const,
    request: { params: idParam },
    responses: { 200: view, ...refusals },
  });
  const pay = createRoute({
    method: "post",
    path: "/inn/folios/{id}/payments",
    operationId: "recordFolioPayment",
    tags: ["inn"],
    summary: "Take a payment on the folio: cash, card with its POS reference, or a manual entry",
    middleware: [manage, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders, ...body(folioPaymentSchema) },
    responses: {
      201: { description: "The folio after the payment", content: json(folioSchema) },
      409: problem(
        "The folio is closed (`details.reason`: folio_closed), a charge waits on it (`charge_pending`), or the day is not open (`day_not_open`)",
      ),
      ...refusals,
      422: problem(
        "Some fields are not valid; an amount above the balance due is refused on `amount` with `details.balance`",
      ),
    },
  });
  const charge = createRoute({
    method: "post",
    path: "/inn/folios/{id}/charges",
    operationId: "startFolioCharge",
    tags: ["inn"],
    summary:
      "Charge the folio through the provider: a push to the guest's phone, or for a card the provider's form",
    middleware: [manage, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders, ...body(startFolioChargeSchema) },
    responses: {
      201: {
        description:
          "The charge: `pending` with what the guest must do, or `failed` with the reason when the provider refused or could not be reached",
        content: json(chargeSchema),
      },
      409: problem(
        "The folio is closed (`folio_closed`), a charge already waits on it (`charge_pending`), or the day is not open (`day_not_open`)",
      ),
      503: problem(
        "No provider is switched on for the method (`details.reason`: provider_unavailable): record the payment by hand",
      ),
      ...refusals,
      422: problem(
        "Some fields are not valid; an amount above the balance due is refused on `amount` with `details.balance`",
      ),
    },
  });
  const reverse = createRoute({
    method: "post",
    path: "/inn/folios/{id}/lines/{lineId}/reverse",
    operationId: "reverseFolioLine",
    tags: ["inn"],
    summary:
      "Reverse a night or room charge with a reason, optionally posting a room charge to the right room",
    middleware: [manage, idempotent(deps)] as const,
    request: { params: lineParams, headers: idempotencyHeaders, ...body(reverseFolioLineSchema) },
    responses: {
      201: { description: "The folio with the reversal", content: json(folioSchema) },
      409: problem(
        "Not allowed (`details.reason`): folio_closed, not_reversible (a payment), already_reversed, would_owe_guest (with `details.balance`), or room_not_occupied for `moveTo`",
      ),
      ...refusals,
      422: problem(
        "Some fields are not valid; a surname that does not match the guest of `moveTo.roomId` is refused on `moveTo.surname`",
      ),
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(get, async (c) => {
      const result = await folio().getFolio(c.var.principal, c.req.valid("param").id);
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(pay, async (c) => {
      const result = await folio().recordPayment(
        c.var.principal,
        c.req.valid("param").id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 201);
    })
    .openapi(charge, async (c) => {
      const result = await folio().startCharge(
        c.var.principal,
        c.req.valid("param").id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 201);
    })
    .openapi(reverse, async (c) => {
      const { id, lineId } = c.req.valid("param");
      const result = await folio().reverseLine(
        c.var.principal,
        id,
        lineId,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 201);
    });
}
