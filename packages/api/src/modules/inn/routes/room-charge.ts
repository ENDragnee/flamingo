import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { billPaymentSchema, chargeableRoomSchema, roomChargeSchema } from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { body, idParam, json, problem, unwrapped } from "../../../http";
import { idempotencyHeaders, idempotent } from "../../../middleware/idempotency";
import { requirePermission } from "../../../middleware/principal";

/**
 * Charge to room (FEATURE-0606, EPIC-06/D19): the rooms a bill may be
 * charged to, and the charge itself, which `billing` makes through
 * `payPart`. Both need `inn.folio.charge`, so the `inn` flag decides them
 * (D22); the charge also needs billing's owner rule (EPIC-04/D1). The
 * charge accepts an `Idempotency-Key` (D23). Neither answer holds anything
 * about the guest.
 */
export function roomChargeRoutes(deps: ApiDeps) {
  const roomCharge = () => {
    const group = deps.modules?.inn?.roomCharge;
    if (!group) throw new ApiProblem("unavailable", "Charge to room is not configured");
    return group;
  };
  // `inn.folio.charge` before the body is read, so a switched-off inn
  // answers 403 whatever is sent (D22); billing's own rule follows.
  const charger = requirePermission(deps.guard, "inn.folio.charge");

  const chargeable = createRoute({
    method: "get",
    path: "/inn/rooms/chargeable",
    operationId: "listChargeableRooms",
    tags: ["inn"],
    summary: "Rooms with a checked-in guest and an open folio, by number; nothing about the guest",
    middleware: [charger] as const,
    responses: {
      200: {
        description: "The rooms a bill may be charged to",
        content: json(z.array(chargeableRoomSchema)),
      },
      403: problem("Not allowed: no `inn.folio.charge`, or the inn is switched off"),
      ...errorResponses,
    },
  });
  const charge = createRoute({
    method: "post",
    path: "/bill-parts/{id}/room-charge",
    operationId: "chargeToRoom",
    tags: ["inn"],
    summary: "Pay one part onto a checked-in guest's folio, checked with the guest's surname",
    middleware: [charger, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders, ...body(roomChargeSchema) },
    responses: {
      201: { description: "The bill after the charge", content: json(billPaymentSchema) },
      403: problem(
        "Not allowed: no `inn.folio.charge` (or the inn is switched off), no permission to take payment, or not the bill's owner (`details.reason`)",
      ),
      404: problem("No such part or room"),
      409: problem(
        "Payment is locked (`details.reason`), a charge waits on the part (`charge_pending`), no guest is checked in to the room (`room_not_occupied`), the day is not open, or the part was already paid",
      ),
      422: problem(
        "Some fields are not valid: the surname does not match the guest, or the part has nothing to pay",
      ),
      429: problem(
        "Too many wrong surnames for this room: charges to it are refused for a while (`Retry-After`)",
      ),
      ...errorResponses,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(chargeable, async (c) => {
      const result = await roomCharge().chargeableRooms(c.var.principal);
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(charge, async (c) => {
      const result = await roomCharge().chargeToRoom(
        c.var.principal,
        c.req.valid("param").id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      if (!result.ok && result.error.code === "rate_limited") {
        const retryAfter = result.error.details?.retryAfter;
        if (typeof retryAfter === "number") c.header("retry-after", String(retryAfter));
      }
      return c.json({ data: unwrapped(result) }, 201);
    });
}
