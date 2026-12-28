import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import type { Guard } from "@waldo/authz";
import { can, type PermissionKey, type StaffActor } from "@waldo/capabilities";
import { changeRoomStatusSchema, housekeepingBoardSchema, roomSchema } from "@waldo/contracts";
import { createMiddleware } from "hono/factory";
import type { ApiDeps } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { body, idParam, json, problem, unwrapped } from "../../../http";
import type { PrincipalVariables } from "../../../middleware/principal";

/**
 * Room status changes and the housekeeping board (FEATURE-0607,
 * EPIC-06/D20): `deps.modules?.inn?.housekeeping`. Which permission a
 * change needs depends on its `to` (a cleaning step `inn.room.clean`, out
 * of order and fixed `inn.room.out-of-order`), and the board takes either
 * `inn.room.clean` or `inn.room.view`. So each route first requires any of
 * its permissions, before the body is read, and the use case checks the
 * exact one; the `inn` flag refuses all of them with `module-off` (D22).
 */
export function housekeepingRoutes(deps: ApiDeps) {
  const housekeeping = () => {
    const group = deps.modules?.inn?.housekeeping;
    if (!group) throw new ApiProblem("unavailable", "Housekeeping is not configured");
    return group;
  };
  const housekeeper = requireAnyPermission(deps.guard, ["inn.room.clean", "inn.room.out-of-order"]);
  const viewer = requireAnyPermission(deps.guard, ["inn.room.clean", "inn.room.view"]);

  const changeStatus = createRoute({
    method: "post",
    path: "/inn/rooms/{id}/status",
    operationId: "changeRoomStatus",
    tags: ["inn"],
    summary:
      "Start or finish cleaning a room, take it out of order with a note, or put it back in service",
    middleware: [housekeeper] as const,
    request: { params: idParam, ...body(changeRoomStatusSchema) },
    responses: {
      200: { description: "The room with its new status", content: json(roomSchema) },
      403: problem("Not allowed, or the inn module is switched off"),
      404: problem("No such room"),
      409: problem(
        "Not the room's next step (`details.reason`: not_allowed_now, room_occupied, with `details.status`), or the room changed (`record_changed`)",
      ),
      422: problem("Some fields are not valid: out of order needs a note"),
      ...errorResponses,
    },
  });
  const board = createRoute({
    method: "get",
    path: "/inn/housekeeping",
    operationId: "getHousekeepingBoard",
    tags: ["inn"],
    summary:
      "Every live room grouped by status, arrivals today first, and the arrivals still waiting for a room",
    middleware: [viewer] as const,
    responses: {
      200: { description: "The housekeeping board", content: json(housekeepingBoardSchema) },
      403: problem("Not allowed, or the inn module is switched off"),
      ...errorResponses,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(changeStatus, async (c) => {
      const result = await housekeeping().changeStatus(
        c.var.principal,
        c.req.valid("param").id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(board, async (c) => {
      const result = await housekeeping().board(c.var.principal);
      return c.json({ data: unwrapped(result) }, 200);
    });
}

/**
 * Requires that the principal holds at least one of `permissions`, before
 * the request's body is read. A principal holding none is refused through
 * `guard.authorize` with the first, so the refusal (`module-off` while the
 * flag is off) and its record are the guard's own.
 */
function requireAnyPermission(
  guard: Guard<StaffActor, PermissionKey> | undefined,
  permissions: readonly [PermissionKey, ...PermissionKey[]],
) {
  return createMiddleware<{ Variables: PrincipalVariables<StaffActor> }>(async (c, next) => {
    if (!guard) throw new ApiProblem("unavailable", "Sign-in is not configured");
    const headers = c.req.raw.headers;
    const principal = await guard.requirePrincipal(headers);
    const held = permissions.some((permission) => can(principal, permission));
    c.set("principal", held ? principal : await guard.authorize(headers, permissions[0]));
    await next();
  });
}
