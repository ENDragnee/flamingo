import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { reservationSchema, seatableTableSchema, seatReservationSchema } from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { body, idParam, json, problem, unwrapped } from "../../../http";
import { idempotencyHeaders, idempotent } from "../../../middleware/idempotency";
import { requirePermission } from "../../../middleware/principal";

/**
 * Seating and the seatable tables (FEATURE-0503, EPIC-05/D8):
 * `lounge.reservation.seat`. Seating opens the table's bill and accepts an
 * `Idempotency-Key` (D13), so a retry opens one bill.
 */
export function seatingRoutes(deps: ApiDeps) {
  const seating = () => {
    const group = deps.modules?.lounge?.seating;
    if (!group) throw new ApiProblem("unavailable", "Seating is not configured");
    return group;
  };
  const seat = requirePermission(deps.guard, "lounge.reservation.seat");
  const refusals = {
    403: problem("Not allowed"),
    404: problem("No such reservation"),
    409: problem(
      "Not seatable (`details.reason`: not_booked, not_seatable_now, over_capacity, overlap with `details.clash`, table_has_bill, day_not_open)",
    ),
    422: problem(
      "Some fields are not valid: a table outside the booked section, or no waiter for an unassigned table (`ownerId`)",
    ),
    ...errorResponses,
  };

  const seatReservation = createRoute({
    method: "post",
    path: "/reservations/{id}/seat",
    operationId: "seatReservation",
    tags: ["lounge"],
    summary: "Seat a booked reservation at a free table and open its bill",
    middleware: [seat, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders, ...body(seatReservationSchema) },
    responses: {
      200: {
        description: "The seated reservation, with its bill's id",
        content: json(reservationSchema),
      },
      ...refusals,
    },
  });
  const listSeatableTables = createRoute({
    method: "get",
    path: "/reservations/{id}/tables",
    operationId: "listSeatableTables",
    tags: ["lounge"],
    summary: "The free tables a booked reservation can be seated at, the right section's first",
    middleware: [seat] as const,
    request: { params: idParam },
    responses: {
      200: { description: "Free tables", content: json(z.array(seatableTableSchema)) },
      ...refusals,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(seatReservation, async (c) => {
      const result = await seating().seat(
        c.var.principal,
        c.req.valid("param").id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(listSeatableTables, async (c) => {
      const result = await seating().seatableTables(c.var.principal, c.req.valid("param").id);
      return c.json({ data: unwrapped(result) }, 200);
    });
}
