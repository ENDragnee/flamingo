import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { cancelReservationSchema, reservationSchema } from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { body, idParam, json, problem, unwrapped } from "../../../http";
import { idempotencyHeaders, idempotent } from "../../../middleware/idempotency";
import { requirePermission } from "../../../middleware/principal";

/**
 * Cancel, no-show and "Left without ordering" (FEATURE-0504; EPIC-05/D9,
 * D10): `deps.modules?.lounge?.ending`. Each accepts an `Idempotency-Key`
 * (D13), so a retry over weak Wi-Fi ends the reservation once.
 */
export function endingRoutes(deps: ApiDeps) {
  const ending = () => {
    const group = deps.modules?.lounge?.ending;
    if (!group) throw new ApiProblem("unavailable", "Reservations are not configured");
    return group;
  };
  const book = requirePermission(deps.guard, "lounge.reservation.book");
  const seat = requirePermission(deps.guard, "lounge.reservation.seat");
  const ended = { description: "The reservation as it ended", content: json(reservationSchema) };
  const refusals = {
    403: problem("Not allowed, or the lounge is switched off"),
    404: problem("No such reservation"),
    422: problem("Some fields are not valid"),
    ...errorResponses,
  };

  const cancel = createRoute({
    method: "post",
    path: "/reservations/{id}/cancel",
    operationId: "cancelReservation",
    tags: ["lounge"],
    summary: "Cancel a booked reservation, with a note for the audit log",
    middleware: [book, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders, ...body(cancelReservationSchema) },
    responses: {
      200: ended,
      409: problem("Only a booked reservation can be cancelled (`not_booked`)"),
      ...refusals,
    },
  });
  const noShow = createRoute({
    method: "post",
    path: "/reservations/{id}/no-show",
    operationId: "markReservationNoShow",
    tags: ["lounge"],
    summary: "Mark a booked reservation a no-show once its start has passed",
    middleware: [book, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders },
    responses: {
      200: ended,
      409: problem(
        "Only a booked reservation can be marked a no-show (`not_booked`), and only after its start (`not_started`)",
      ),
      ...refusals,
    },
  });
  const left = createRoute({
    method: "post",
    path: "/reservations/{id}/left",
    operationId: "markReservationLeft",
    tags: ["lounge"],
    summary: "Left without ordering: close a seated reservation's empty bill and complete it",
    middleware: [seat, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders },
    responses: {
      200: ended,
      409: problem(
        "The reservation is not seated, or a round was sent on its bill (`bill_has_rounds`)",
      ),
      ...refusals,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(cancel, async (c) => {
      const result = await ending().cancel(
        c.var.principal,
        c.req.valid("param").id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(noShow, async (c) => {
      const result = await ending().noShow(
        c.var.principal,
        c.req.valid("param").id,
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(left, async (c) => {
      const result = await ending().left(
        c.var.principal,
        c.req.valid("param").id,
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    });
}
