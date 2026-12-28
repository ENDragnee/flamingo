import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  confirmLoungeRequestSchema,
  confirmRoomRequestSchema,
  requestSchema,
} from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { body, idParam, json, problem, unwrapped } from "../../../http";
import { idempotencyHeaders, idempotent } from "../../../middleware/idempotency";
import { requirePermission } from "../../../middleware/principal";

/**
 * Confirm by saving the booking or reservation, or by linking one made by
 * hand (FEATURE-0804; EPIC-08/D11, D12): `deps.modules?.requests?.confirm`.
 * Each route lists both its permissions in `middleware`, before
 * `idempotent` and before the body is read (D8), so a waiter, or the inn or
 * lounge switched off, gets 403 even for an empty body. Both accept an
 * `Idempotency-Key`.
 */
export function confirmRoutes(deps: ApiDeps) {
  const confirm = () => {
    const group = deps.modules?.requests?.confirm;
    if (!group) throw new ApiProblem("unavailable", "Confirming requests is not configured");
    return group;
  };
  const handler = requirePermission(deps.guard, "requests.request.handle");
  const booker = requirePermission(deps.guard, "inn.booking.manage");
  const reserver = requirePermission(deps.guard, "lounge.reservation.book");
  const confirmed = {
    description: "The request as confirmed, with its link",
    content: json(requestSchema),
  };
  const refusals = {
    403: problem("Not allowed, or requests, the inn or the lounge are switched off"),
    404: problem("No such request"),
    409: problem(
      "Already decided (not_open), changed since it was loaded, the other kind (wrong_kind), a link that has ended (not_live) or is on another request (already_linked), or the inn's or lounge's own refusal",
    ),
    422: problem("Some fields are not valid, or no such booking or reservation to link"),
    ...errorResponses,
  };

  const booking = createRoute({
    method: "post",
    path: "/requests/{id}/booking",
    operationId: "confirmRoomRequest",
    tags: ["requests"],
    summary: "Confirm a room request by saving its booking, or by linking one",
    middleware: [handler, booker, idempotent(deps)] as const,
    request: {
      params: idParam,
      headers: idempotencyHeaders,
      ...body(confirmRoomRequestSchema),
    },
    responses: { 200: confirmed, ...refusals },
  });
  const reservation = createRoute({
    method: "post",
    path: "/requests/{id}/reservation",
    operationId: "confirmLoungeRequest",
    tags: ["requests"],
    summary: "Confirm a lounge request by saving its reservation, or by linking one",
    middleware: [handler, reserver, idempotent(deps)] as const,
    request: {
      params: idParam,
      headers: idempotencyHeaders,
      ...body(confirmLoungeRequestSchema),
    },
    responses: { 200: confirmed, ...refusals },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(booking, async (c) => {
      const { id } = c.req.valid("param");
      const result = await confirm().booking(
        c.var.principal,
        id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(reservation, async (c) => {
      const { id } = c.req.valid("param");
      const result = await confirm().reservation(
        c.var.principal,
        id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    });
}
