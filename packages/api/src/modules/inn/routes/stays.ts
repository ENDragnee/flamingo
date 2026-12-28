import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  bookingWithContactSchema,
  changeDepartureSchema,
  checkInRoomSchema,
  checkInSchema,
  checkOutSchema,
  moveRoomSchema,
  staySchema,
} from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { body, idParam, json, problem, unwrapped } from "../../../http";
import { idempotencyHeaders, idempotent } from "../../../middleware/idempotency";
import { requirePermission } from "../../../middleware/principal";

/**
 * Check-in, check-out, departure and moves (FEATURE-0604; EPIC-06/D11, D13
 * to D15): `deps.modules?.inn?.stays`, all `inn.booking.manage`. Check-in and
 * check-out accept an `Idempotency-Key` (D23), so a retry over weak Wi-Fi
 * acts once; the departure and the move are version-checked.
 */
export function stayRoutes(deps: ApiDeps) {
  const stays = () => {
    const group = deps.modules?.inn?.stays;
    if (!group) throw new ApiProblem("unavailable", "Stays are not configured");
    return group;
  };
  const manage = requirePermission(deps.guard, "inn.booking.manage");
  const refusals = {
    403: problem("Not allowed, or the inn is switched off"),
    404: problem("No such booking"),
    422: problem("Some fields are not valid"),
    ...errorResponses,
  };
  const stay = {
    description: "The booking, with the guest's contact, and its folio",
    content: json(staySchema),
  };
  const booking = {
    description: "The booking, with the guest's contact",
    content: json(bookingWithContactSchema),
  };

  const checkIn = createRoute({
    method: "post",
    path: "/inn/bookings/{id}/check-in",
    operationId: "checkInBooking",
    tags: ["inn"],
    summary: "Check a booked guest into a ready room: their ID, the folio and the first night",
    middleware: [manage, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders, ...body(checkInSchema) },
    responses: {
      200: stay,
      409: problem(
        "Not today (`not_arrived`, `stay_over`), not booked (`checked_in`, `not_live`), the room is not ready (`room_not_ready`) or booked (`room_booked`), or the booking changed (`record_changed`)",
      ),
      ...refusals,
    },
  });
  const checkInRooms = createRoute({
    method: "get",
    path: "/inn/bookings/{id}/rooms",
    operationId: "listCheckInRooms",
    tags: ["inn"],
    summary: "The rooms of the booking's type free for its stay, ready ones first",
    middleware: [manage] as const,
    request: { params: idParam },
    responses: {
      200: { description: "Rooms to check in to", content: json(z.array(checkInRoomSchema)) },
      409: problem("The booking is checked in (`checked_in`) or has ended (`not_live`)"),
      ...refusals,
    },
  });
  const checkOut = createRoute({
    method: "post",
    path: "/inn/bookings/{id}/check-out",
    operationId: "checkOutBooking",
    tags: ["inn"],
    summary:
      "Post the due nights, then check a settled stay out: the folio closes, the room is dirty",
    middleware: [manage, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders, ...body(checkOutSchema) },
    responses: {
      200: stay,
      409: problem(
        "The folio has a balance (`balance_due`) or a charge waiting (`charge_pending`), the guest is not checked in (`not_checked_in`, `not_live`), or the booking changed (`record_changed`)",
      ),
      ...refusals,
    },
  });
  const changeDeparture = createRoute({
    method: "post",
    path: "/inn/bookings/{id}/departure",
    operationId: "changeBookingDeparture",
    tags: ["inn"],
    summary: "Extend or shorten a checked-in stay",
    middleware: [manage] as const,
    request: { params: idParam, ...body(changeDepartureSchema) },
    responses: {
      200: booking,
      409: problem(
        "The room is booked on an extra night (`room_booked`, with `moveTo`), the type is full (`no_room_free`), the guest is not checked in (`not_checked_in`, `not_live`), or the booking changed (`record_changed`)",
      ),
      ...refusals,
    },
  });
  const move = createRoute({
    method: "post",
    path: "/inn/bookings/{id}/move",
    operationId: "moveBookingRoom",
    tags: ["inn"],
    summary: "Move a checked-in guest to another ready room, keeping or taking its rate",
    middleware: [manage] as const,
    request: { params: idParam, ...body(moveRoomSchema) },
    responses: {
      200: booking,
      409: problem(
        "The room is not ready (`room_not_ready`) or booked (`room_booked`), its type is full (`no_room_free`), the guest is not checked in (`not_checked_in`, `not_live`), or the booking changed (`record_changed`)",
      ),
      ...refusals,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(checkIn, async (c) => {
      const result = await stays().checkIn(
        c.var.principal,
        c.req.valid("param").id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(checkInRooms, async (c) => {
      const result = await stays().checkInRooms(c.var.principal, c.req.valid("param").id);
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(checkOut, async (c) => {
      const result = await stays().checkOut(
        c.var.principal,
        c.req.valid("param").id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(changeDeparture, async (c) => {
      const result = await stays().changeDeparture(
        c.var.principal,
        c.req.valid("param").id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(move, async (c) => {
      const result = await stays().move(
        c.var.principal,
        c.req.valid("param").id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    });
}
