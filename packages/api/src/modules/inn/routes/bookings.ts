import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  availabilityQuerySchema,
  availabilitySchema,
  bookingWithContactSchema,
  cancelBookingSchema,
  createBookingSchema,
  updateBookingSchema,
} from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { body, idParam, json, problem, unwrapped } from "../../../http";
import { idempotencyHeaders, idempotent } from "../../../middleware/idempotency";
import { requirePermission } from "../../../middleware/principal";

/**
 * Bookings, availability, change, cancel and no-show (FEATURE-0603;
 * EPIC-06/D7 to D10, D23): `deps.modules?.inn?.bookings`, all behind
 * `inn.booking.manage`. Create, cancel and no-show accept an
 * `Idempotency-Key`; a change is version-checked instead.
 */
export function bookingRoutes(deps: ApiDeps) {
  const bookings = () => {
    const group = deps.modules?.inn?.bookings;
    if (!group) throw new ApiProblem("unavailable", "Bookings are not configured");
    return group;
  };
  const manage = requirePermission(deps.guard, "inn.booking.manage");
  const booking = {
    description: "The booking, with the guest's phone and ID",
    content: json(bookingWithContactSchema),
  };
  const refusals = {
    403: problem("Not allowed, or the inn is switched off"),
    404: problem("No such booking"),
    422: problem("Some fields are not valid"),
    ...errorResponses,
  };
  const placeRefusals = problem(
    "Refused by availability (`details.reason`: no_room_free with `details.nights`, room_booked with `details.clash`, room_out_of_order with `details.note`)",
  );

  const create = createRoute({
    method: "post",
    path: "/inn/bookings",
    operationId: "createBooking",
    tags: ["inn"],
    summary: "Book a room type or a specific room for a guest",
    middleware: [manage, idempotent(deps)] as const,
    request: { headers: idempotencyHeaders, ...body(createBookingSchema) },
    responses: { 201: booking, 409: placeRefusals, ...refusals },
  });
  const getOne = createRoute({
    method: "get",
    path: "/inn/bookings/{id}",
    operationId: "getBooking",
    tags: ["inn"],
    summary: "One booking, with the guest's phone and ID",
    middleware: [manage] as const,
    request: { params: idParam },
    responses: { 200: booking, ...refusals },
  });
  const change = createRoute({
    method: "patch",
    path: "/inn/bookings/{id}",
    operationId: "updateBooking",
    tags: ["inn"],
    summary: "Change a booking: everything before check-in, the guest's details after",
    middleware: [manage] as const,
    request: { params: idParam, ...body(updateBookingSchema) },
    responses: {
      200: booking,
      409: problem(
        "Changed since it was loaded, refused by availability (no_room_free, room_booked, room_out_of_order), or not changeable now (`details.reason`: checked_in, not_live)",
      ),
      ...refusals,
    },
  });
  const cancel = createRoute({
    method: "post",
    path: "/inn/bookings/{id}/cancel",
    operationId: "cancelBooking",
    tags: ["inn"],
    summary: "Cancel a booking before check-in, with a note for the audit log",
    middleware: [manage, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders, ...body(cancelBookingSchema) },
    responses: {
      200: booking,
      409: problem(
        "Only a booked booking can be cancelled (`details.reason`: checked_in, not_live)",
      ),
      ...refusals,
    },
  });
  const noShow = createRoute({
    method: "post",
    path: "/inn/bookings/{id}/no-show",
    operationId: "markBookingNoShow",
    tags: ["inn"],
    summary: "Mark a booking no-show once its check-in date has passed",
    middleware: [manage, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders },
    responses: {
      200: booking,
      409: problem(
        "Only a booked booking can be marked no-show (`details.reason`: checked_in, not_live), and only after its check-in date (`not_started`)",
      ),
      ...refusals,
    },
  });
  const availability = createRoute({
    method: "get",
    path: "/inn/availability",
    operationId: "getInnAvailability",
    tags: ["inn"],
    summary: "Per room type and night, the rooms free; and the rooms free for the whole range",
    middleware: [manage] as const,
    request: { query: availabilityQuerySchema },
    responses: {
      200: {
        description: "Availability for the nights [from, to)",
        content: json(availabilitySchema),
      },
      403: problem("Not allowed, or the inn is switched off"),
      422: problem("Some fields are not valid"),
      ...errorResponses,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(create, async (c) => {
      const result = await bookings().create(
        c.var.principal,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 201);
    })
    .openapi(availability, async (c) => {
      const result = await bookings().availability(c.var.principal, c.req.valid("query"));
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(getOne, async (c) => {
      const result = await bookings().get(c.var.principal, c.req.valid("param").id);
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(change, async (c) => {
      const result = await bookings().change(
        c.var.principal,
        c.req.valid("param").id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(cancel, async (c) => {
      const result = await bookings().cancel(
        c.var.principal,
        c.req.valid("param").id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(noShow, async (c) => {
      const result = await bookings().noShow(
        c.var.principal,
        c.req.valid("param").id,
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    });
}
