import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  reservationListQuerySchema,
  reservationListSchema,
  upcomingReservationsSchema,
} from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { json, problem } from "../../../http";
import { requirePermission } from "../../../middleware/principal";

/**
 * The Reservations list and the table board (FEATURE-0505, EPIC-05/D11):
 * `deps.modules?.lounge?.lists`. Both need `lounge.reservation.view`, which
 * the `lounge` flag switches off with `module-off` (D12).
 */
export function listRoutes(deps: ApiDeps) {
  const lists = () => {
    const group = deps.modules?.lounge?.lists;
    if (!group) throw new ApiProblem("unavailable", "Reservations are not configured");
    return group;
  };
  const viewer = requirePermission(deps.guard, "lounge.reservation.view");
  const readers = {
    403: problem("Not allowed, or the lounge module is switched off"),
    ...errorResponses,
  };

  // `/reservations/upcoming` before any `/reservations/{id}` another feature adds.
  const upcoming = createRoute({
    method: "get",
    path: "/reservations/upcoming",
    operationId: "listUpcomingReservations",
    tags: ["lounge"],
    summary:
      "For each live table its next booking within 3 hours, and each section's count of section bookings",
    middleware: [viewer] as const,
    responses: {
      200: {
        description: "The table board's reservations",
        content: json(upcomingReservationsSchema),
      },
      ...readers,
    },
  });
  const list = createRoute({
    method: "get",
    path: "/reservations",
    operationId: "listReservations",
    tags: ["lounge"],
    summary: "Today's, coming or past reservations, with each view's count",
    middleware: [viewer] as const,
    request: { query: reservationListQuerySchema },
    responses: {
      200: {
        description: "One view of the Reservations screen",
        content: json(reservationListSchema),
      },
      ...readers,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(upcoming, async (c) => c.json({ data: await lists().upcoming(c.var.principal) }, 200))
    .openapi(list, async (c) =>
      c.json({ data: await lists().list(c.var.principal, c.req.valid("query")) }, 200),
    );
}
