import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  createStaffSchema,
  dataEnvelope,
  errorBodySchema,
  resetStaffPasswordSchema,
  staffMemberSchema,
  updateStaffSchema,
} from "@waldo/contracts";
import type { Result } from "@waldo/shared";
import type { ApiDeps, UseCaseError } from "../deps";
import { ApiProblem, errorResponses, validationHook } from "../errors";
import { requirePermission } from "../middleware/principal";

const one = { "application/json": { schema: dataEnvelope(staffMemberSchema) } };
const problem = (description: string) => ({
  description,
  content: { "application/json": { schema: errorBodySchema } },
});
const idParam = z.object({ id: z.string().min(1) });

/** Staff management (FEATURE-0104): accounts, never their passwords. */
export function staffRoutes(deps: ApiDeps) {
  const staff = () => {
    if (!deps.staff) throw new ApiProblem("unavailable", "Staff management is not configured");
    return deps.staff;
  };
  const manage = requirePermission(deps.guard, "staff.account.manage");
  const refusals = {
    403: problem("Not allowed, or refused by a rule: the account's own or the last active admin"),
    404: problem("No such staff member"),
    409: problem("Changed since it was loaded, or already in that state"),
    422: problem("Some fields are not valid"),
    ...errorResponses,
  };

  const list = createRoute({
    method: "get",
    path: "/staff",
    operationId: "listStaff",
    tags: ["staff"],
    summary: "Every staff account, with its role and status",
    middleware: [manage] as const,
    responses: {
      200: {
        description: "Every account, by name",
        content: { "application/json": { schema: dataEnvelope(z.array(staffMemberSchema)) } },
      },
      ...errorResponses,
    },
  });

  const create = createRoute({
    method: "post",
    path: "/staff",
    operationId: "createStaff",
    tags: ["staff"],
    summary: "Add a staff account with one role and a temporary password",
    middleware: [manage] as const,
    request: {
      body: { required: true, content: { "application/json": { schema: createStaffSchema } } },
    },
    responses: { 201: { description: "The new account", content: one }, ...refusals },
  });

  const update = createRoute({
    method: "patch",
    path: "/staff/{id}",
    operationId: "updateStaff",
    tags: ["staff"],
    summary: "Change a staff member's name and role",
    middleware: [manage] as const,
    request: {
      params: idParam,
      body: { required: true, content: { "application/json": { schema: updateStaffSchema } } },
    },
    responses: { 200: { description: "The account as saved", content: one }, ...refusals },
  });

  const action = (path: string, operationId: string, summary: string) =>
    createRoute({
      method: "post",
      path: `/staff/{id}/${path}`,
      operationId,
      tags: ["staff"],
      summary,
      middleware: [manage] as const,
      request: { params: idParam },
      responses: { 200: { description: "The account as saved", content: one }, ...refusals },
    });
  const deactivate = action(
    "deactivate",
    "deactivateStaff",
    "Deactivate an account and end its sessions",
  );
  const reactivate = action("reactivate", "reactivateStaff", "Let a deactivated account sign in");

  const resetPassword = createRoute({
    method: "post",
    path: "/staff/{id}/password-reset",
    operationId: "resetStaffPassword",
    tags: ["staff"],
    summary: "Set a temporary password, to be changed at next sign-in",
    middleware: [manage] as const,
    request: {
      params: idParam,
      body: {
        required: true,
        content: { "application/json": { schema: resetStaffPasswordSchema } },
      },
    },
    responses: { 200: { description: "The account as saved", content: one }, ...refusals },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(list, async (c) => c.json({ data: await staff().list(c.var.principal) }, 200))
    .openapi(create, async (c) => {
      const result = await staff().create(c.var.principal, c.req.valid("json"), c.req.raw.headers);
      return c.json({ data: unwrapped(result) }, 201);
    })
    .openapi(update, async (c) => {
      const { id } = c.req.valid("param");
      const result = await staff().update(
        c.var.principal,
        id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(deactivate, async (c) => {
      const { id } = c.req.valid("param");
      const result = await staff().deactivate(c.var.principal, id, c.req.raw.headers);
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(reactivate, async (c) => {
      const { id } = c.req.valid("param");
      const result = await staff().reactivate(c.var.principal, id, c.req.raw.headers);
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(resetPassword, async (c) => {
      const { id } = c.req.valid("param");
      const result = await staff().resetPassword(
        c.var.principal,
        id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    });
}

/** The value, or the use case's error as the `{ error }` response. */
export function unwrapped<T>(result: Result<T, UseCaseError>): T {
  if (result.ok) return result.value;
  const { code, message, fields, details } = result.error;
  const all = { ...details, ...(fields && { fields }) };
  throw new ApiProblem(code, message, Object.keys(all).length > 0 ? all : undefined);
}
