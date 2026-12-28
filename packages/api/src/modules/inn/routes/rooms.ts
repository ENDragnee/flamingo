import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  createRoomSchema,
  createRoomTypeSchema,
  innSettingsSchema,
  removeRoomSchema,
  roomSchema,
  roomTypeSchema,
  updateInnSettingsSchema,
  updateRoomSchema,
  updateRoomTypeSchema,
} from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { body, idParam, json, problem, unwrapped } from "../../../http";
import { requirePermission, requirePrincipal } from "../../../middleware/principal";

/**
 * Room types, rooms and the inn settings (FEATURE-0602; EPIC-06/D4 to D6):
 * `deps.modules?.inn?.rooms`. Every write is version-checked (DEC-0020)
 * rather than idempotent (D23). `GET /inn/settings` lets in any signed-in
 * person and leaves the permission check, one of four (D6), to the use case.
 */
export function roomRoutes(deps: ApiDeps) {
  const rooms = () => {
    const group = deps.modules?.inn?.rooms;
    if (!group) throw new ApiProblem("unavailable", "Rooms are not configured");
    return group;
  };
  const manage = requirePermission(deps.guard, "inn.room.manage");
  const manageSettings = requirePermission(deps.guard, "inn.settings.manage");
  const signedIn = requirePrincipal(deps.guard);
  const refusals = (notFound: string, conflict: string) => ({
    403: problem("Not allowed"),
    404: problem(notFound),
    409: problem(conflict),
    422: problem("Some fields are not valid"),
    ...errorResponses,
  });
  const typeRefusals = refusals("No such room type", "Changed since it was loaded");
  const roomRefusals = refusals(
    "No such room",
    "Changed since it was loaded, a number another room has (`duplicate_number`), a booking that holds the room (`room_has_booking`, `details.bookings`) or a type left short of rooms (`type_full`, `details.night`)",
  );
  const roomType = { description: "The room type as saved", content: json(roomTypeSchema) };
  const room = { description: "The room as saved", content: json(roomSchema) };
  const settings = { description: "The inn's times", content: json(innSettingsSchema) };

  const listTypes = createRoute({
    method: "get",
    path: "/inn/room-types",
    operationId: "listRoomTypes",
    tags: ["inn"],
    summary: "Every room type, with its live rooms counted",
    middleware: [manage] as const,
    responses: {
      200: { description: "The room types by name", content: json(z.array(roomTypeSchema)) },
      403: problem("Not allowed"),
      ...errorResponses,
    },
  });
  const createType = createRoute({
    method: "post",
    path: "/inn/room-types",
    operationId: "createRoomType",
    tags: ["inn"],
    summary: "Add a room type",
    middleware: [manage] as const,
    request: body(createRoomTypeSchema),
    responses: { 201: roomType, ...typeRefusals },
  });
  const updateType = createRoute({
    method: "patch",
    path: "/inn/room-types/{id}",
    operationId: "updateRoomType",
    tags: ["inn"],
    summary: "Change a room type or its rate",
    middleware: [manage] as const,
    request: { params: idParam, ...body(updateRoomTypeSchema) },
    responses: { 200: roomType, ...typeRefusals },
  });
  const listRooms = createRoute({
    method: "get",
    path: "/inn/rooms",
    operationId: "listRooms",
    tags: ["inn"],
    summary: "The live rooms by number",
    middleware: [manage] as const,
    responses: {
      200: { description: "The rooms by number", content: json(z.array(roomSchema)) },
      403: problem("Not allowed"),
      ...errorResponses,
    },
  });
  const createRoom = createRoute({
    method: "post",
    path: "/inn/rooms",
    operationId: "createRoom",
    tags: ["inn"],
    summary: "Add a room; it starts ready",
    middleware: [manage] as const,
    request: body(createRoomSchema),
    responses: { 201: room, ...roomRefusals },
  });
  const updateRoom = createRoute({
    method: "patch",
    path: "/inn/rooms/{id}",
    operationId: "updateRoom",
    tags: ["inn"],
    summary: "Change a room's number, floor or type",
    middleware: [manage] as const,
    request: { params: idParam, ...body(updateRoomSchema) },
    responses: { 200: room, ...roomRefusals },
  });
  const removeRoom = createRoute({
    method: "delete",
    path: "/inn/rooms/{id}",
    operationId: "removeRoom",
    tags: ["inn"],
    summary: "Remove a room with no current or future booking",
    middleware: [manage] as const,
    request: { params: idParam, ...body(removeRoomSchema) },
    responses: {
      200: { description: "The room as removed", content: json(roomSchema) },
      ...roomRefusals,
    },
  });
  const getSettings = createRoute({
    method: "get",
    path: "/inn/settings",
    operationId: "getInnSettings",
    tags: ["inn"],
    summary: "The check-in and check-out times",
    middleware: [signedIn] as const,
    responses: { 200: settings, 403: problem("Not allowed"), ...errorResponses },
  });
  const updateSettings = createRoute({
    method: "patch",
    path: "/inn/settings",
    operationId: "updateInnSettings",
    tags: ["inn"],
    summary: "Change the check-in and check-out times",
    middleware: [manageSettings] as const,
    request: body(updateInnSettingsSchema),
    responses: {
      200: settings,
      403: problem("Not allowed"),
      409: problem("Changed since it was loaded"),
      422: problem("Some fields are not valid"),
      ...errorResponses,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(listTypes, async (c) =>
      c.json({ data: unwrapped(await rooms().listRoomTypes(c.var.principal)) }, 200),
    )
    .openapi(createType, async (c) => {
      const result = await rooms().createRoomType(
        c.var.principal,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 201);
    })
    .openapi(updateType, async (c) => {
      const result = await rooms().updateRoomType(
        c.var.principal,
        c.req.valid("param").id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(listRooms, async (c) =>
      c.json({ data: unwrapped(await rooms().listRooms(c.var.principal)) }, 200),
    )
    .openapi(createRoom, async (c) => {
      const result = await rooms().createRoom(
        c.var.principal,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 201);
    })
    .openapi(updateRoom, async (c) => {
      const result = await rooms().updateRoom(
        c.var.principal,
        c.req.valid("param").id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(removeRoom, async (c) => {
      const result = await rooms().removeRoom(
        c.var.principal,
        c.req.valid("param").id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(getSettings, async (c) =>
      c.json({ data: unwrapped(await rooms().getSettings(c.var.principal)) }, 200),
    )
    .openapi(updateSettings, async (c) => {
      const result = await rooms().updateSettings(
        c.var.principal,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    });
}
