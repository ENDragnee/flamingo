import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { bookingListQuerySchema, bookingListSchema, roomBoardSchema } from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { json, problem, unwrapped } from "../../../http";
import { requirePermission } from "../../../middleware/principal";

/**
 * The room board and the booking lists (FEATURE-0608, EPIC-06/D21):
 * `deps.modules?.inn?.board`. The board needs `inn.room.view` and the lists
 * `inn.booking.manage`; the `inn` flag switches both off with `module-off`
 * (D22).
 */
export function boardRoutes(deps: ApiDeps) {
  const board = () => {
    const group = deps.modules?.inn?.board;
    if (!group) throw new ApiProblem("unavailable", "The room board is not configured");
    return group;
  };
  const viewer = requirePermission(deps.guard, "inn.room.view");
  const desk = requirePermission(deps.guard, "inn.booking.manage");
  const forbidden = { 403: problem("Not allowed, or the inn module is switched off") };

  const roomBoard = createRoute({
    method: "get",
    path: "/inn/board",
    operationId: "getRoomBoard",
    tags: ["inn"],
    summary:
      "Every live room with its stay and arrival, the chips' counts, today's arrivals and departures, and the overbooked nights",
    middleware: [viewer] as const,
    responses: {
      200: { description: "The room board", content: json(roomBoardSchema) },
      ...forbidden,
      ...errorResponses,
    },
  });
  const listBookings = createRoute({
    method: "get",
    path: "/inn/bookings",
    operationId: "listBookings",
    tags: ["inn"],
    summary:
      "Arrivals, in house, departures, coming up or past bookings, with the guest's phone; `q` searches",
    middleware: [desk] as const,
    request: { query: bookingListQuerySchema },
    responses: {
      200: { description: "One view of the Bookings screen", content: json(bookingListSchema) },
      ...forbidden,
      422: problem("The cursor is not one this list gave (`cursor`)"),
      ...errorResponses,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(roomBoard, async (c) => {
      const result = await board().board(c.var.principal);
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(listBookings, async (c) => {
      const result = await board().list(c.var.principal, c.req.valid("query"));
      return c.json({ data: unwrapped(result) }, 200);
    });
}
