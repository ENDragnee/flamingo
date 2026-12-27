import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  createRoleSchema,
  dataEnvelope,
  errorBodySchema,
  roleSchema,
  updateRoleSchema,
} from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { unwrapped } from "../../../http";
import { requirePermission } from "../../../middleware/principal";

const one = { "application/json": { schema: dataEnvelope(roleSchema) } };
const problem = (description: string) => ({
  description,
  content: { "application/json": { schema: errorBodySchema } },
});
const keyParam = z.object({ key: z.string().min(1).max(100) });

/** Roles admin (FEATURE-0109): roles and the permissions they hold. */
export function roleRoutes(deps: ApiDeps) {
  const roles = () => {
    if (!deps.modules?.staff?.roles)
      throw new ApiProblem("unavailable", "Role management is not configured");
    return deps.modules.staff.roles;
  };
  const manage = requirePermission(deps.guard, "staff.role.manage");
  const refusals = {
    403: problem(
      "Not allowed, or refused by a rule: the admin role, a system role, or a role staff hold",
    ),
    404: problem("No such role"),
    409: problem("Changed since it was loaded, or the name is taken"),
    422: problem("Some fields are not valid, such as an undeclared permission or scope"),
    ...errorResponses,
  };

  const list = createRoute({
    method: "get",
    path: "/roles",
    operationId: "listRoles",
    tags: ["roles"],
    summary: "Every role, with its permissions and how many staff hold it",
    middleware: [manage] as const,
    responses: {
      200: {
        description: "System roles first, then by name",
        content: { "application/json": { schema: dataEnvelope(z.array(roleSchema)) } },
      },
      ...errorResponses,
    },
  });

  const create = createRoute({
    method: "post",
    path: "/roles",
    operationId: "createRole",
    tags: ["roles"],
    summary: "Create a custom role with these permissions",
    middleware: [manage] as const,
    request: {
      body: { required: true, content: { "application/json": { schema: createRoleSchema } } },
    },
    responses: { 201: { description: "The new role", content: one }, ...refusals },
  });

  const update = createRoute({
    method: "patch",
    path: "/roles/{key}",
    operationId: "updateRole",
    tags: ["roles"],
    summary: "Rename a role and replace its permissions",
    middleware: [manage] as const,
    request: {
      params: keyParam,
      body: { required: true, content: { "application/json": { schema: updateRoleSchema } } },
    },
    responses: { 200: { description: "The role as saved", content: one }, ...refusals },
  });

  const remove = createRoute({
    method: "delete",
    path: "/roles/{key}",
    operationId: "deleteRole",
    tags: ["roles"],
    summary: "Delete a custom role that no account holds",
    middleware: [manage] as const,
    request: { params: keyParam },
    responses: { 200: { description: "The role as it was", content: one }, ...refusals },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(list, async (c) => c.json({ data: await roles().list(c.var.principal) }, 200))
    .openapi(create, async (c) => {
      const result = await roles().create(c.var.principal, c.req.valid("json"), c.req.raw.headers);
      return c.json({ data: unwrapped(result) }, 201);
    })
    .openapi(update, async (c) => {
      const { key } = c.req.valid("param");
      const result = await roles().update(
        c.var.principal,
        key,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(remove, async (c) => {
      const { key } = c.req.valid("param");
      const result = await roles().remove(c.var.principal, key, c.req.raw.headers);
      return c.json({ data: unwrapped(result) }, 200);
    });
}
