import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { bookingSectionSchema, servingWaiterSchema } from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { json, problem } from "../../../http";
import { requirePermission } from "../../../middleware/principal";

/**
 * What the booking form and the seat dialog choose from (EPIC-05/D3, D8):
 * the places for `lounge.reservation.book` and the waiters for
 * `lounge.reservation.seat`. Front desk may read neither the table board nor
 * the staff list, so these answer only what the two forms need.
 */
export function choiceRoutes(deps: ApiDeps) {
  const choices = () => {
    const group = deps.modules?.lounge?.choices;
    if (!group) throw new ApiProblem("unavailable", "Reservations are not configured");
    return group;
  };
  const book = requirePermission(deps.guard, "lounge.reservation.book");
  const seat = requirePermission(deps.guard, "lounge.reservation.seat");
  const readers = {
    403: problem("Not allowed, or the lounge module is switched off"),
    ...errorResponses,
  };

  const places = createRoute({
    method: "get",
    path: "/reservations/places",
    operationId: "listBookingPlaces",
    tags: ["lounge"],
    summary: "The sections and tables a reservation can be booked for, in floor order",
    middleware: [book] as const,
    responses: {
      200: {
        description: "The live sections with their live tables",
        content: json(z.array(bookingSectionSchema)),
      },
      ...readers,
    },
  });
  const waiters = createRoute({
    method: "get",
    path: "/reservations/waiters",
    operationId: "listServingWaiters",
    tags: ["lounge"],
    summary: "The active waiters who can own the bill of a seated table, by name",
    middleware: [seat] as const,
    responses: {
      200: {
        description: "The active waiters' ids and names",
        content: json(z.array(servingWaiterSchema)),
      },
      ...readers,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(places, async (c) => c.json({ data: await choices().places(c.var.principal) }, 200))
    .openapi(waiters, async (c) => c.json({ data: await choices().waiters(c.var.principal) }, 200));
}
