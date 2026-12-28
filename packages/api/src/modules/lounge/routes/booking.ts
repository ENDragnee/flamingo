import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  createReservationSchema,
  loungeSettingsSchema,
  reservationSchema,
  updateLoungeSettingsSchema,
  updateReservationSchema,
} from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { body, idParam, json, problem, unwrapped } from "../../../http";
import { idempotencyHeaders, idempotent } from "../../../middleware/idempotency";
import { requirePermission, requirePrincipal } from "../../../middleware/principal";

/**
 * Booking, changing and the default length (FEATURE-0502; EPIC-05/D3 to
 * D7, D13): `deps.modules?.lounge?.booking`. Booking accepts an
 * `Idempotency-Key`; a change is version-checked instead.
 */
export function bookingRoutes(deps: ApiDeps) {
  const booking = () => {
    const group = deps.modules?.lounge?.booking;
    if (!group) throw new ApiProblem("unavailable", "Reservations are not configured");
    return group;
  };
  const book = requirePermission(deps.guard, "lounge.reservation.book");
  const manage = requirePermission(deps.guard, "lounge.settings.manage");
  const signedIn = requirePrincipal(deps.guard);
  const refusals = {
    403: problem("Not allowed"),
    404: problem("No such reservation"),
    409: problem(
      "Changed since it was loaded, not booked, or refused by the overlap rule (`details.clash`), or a warning to confirm: over capacity or section full (`details.reason`)",
    ),
    422: problem("Some fields are not valid"),
    ...errorResponses,
  };
  const reservation = {
    description: "The reservation as saved",
    content: json(reservationSchema),
  };
  const settings = {
    description: "The lounge settings",
    content: json(loungeSettingsSchema),
  };

  const create = createRoute({
    method: "post",
    path: "/reservations",
    operationId: "createReservation",
    tags: ["lounge"],
    summary: "Book a table or any table in a section",
    middleware: [book, idempotent(deps)] as const,
    request: { headers: idempotencyHeaders, ...body(createReservationSchema) },
    responses: { 201: reservation, ...refusals },
  });
  const change = createRoute({
    method: "patch",
    path: "/reservations/{id}",
    operationId: "updateReservation",
    tags: ["lounge"],
    summary: "Change a booked reservation",
    middleware: [book] as const,
    request: { params: idParam, ...body(updateReservationSchema) },
    responses: { 200: reservation, ...refusals },
  });
  const getSettings = createRoute({
    method: "get",
    path: "/lounge/settings",
    operationId: "getLoungeSettings",
    tags: ["lounge"],
    summary: "The default reservation length",
    middleware: [signedIn] as const,
    responses: {
      200: settings,
      403: problem("Not allowed"),
      ...errorResponses,
    },
  });
  const updateSettings = createRoute({
    method: "patch",
    path: "/lounge/settings",
    operationId: "updateLoungeSettings",
    tags: ["lounge"],
    summary: "Change the default reservation length",
    middleware: [manage] as const,
    request: body(updateLoungeSettingsSchema),
    responses: {
      200: settings,
      403: problem("Not allowed"),
      409: problem("Changed since it was loaded"),
      422: problem("Some fields are not valid"),
      ...errorResponses,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(create, async (c) => {
      const result = await booking().create(
        c.var.principal,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 201);
    })
    .openapi(change, async (c) => {
      const result = await booking().change(
        c.var.principal,
        c.req.valid("param").id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(getSettings, async (c) =>
      c.json({ data: await booking().getSettings(c.var.principal) }, 200),
    )
    .openapi(updateSettings, async (c) => {
      const result = await booking().updateSettings(
        c.var.principal,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    });
}
