import { z } from "zod";

const name = z.string().trim().min(1, "Enter a name").max(100);

/** One permission a role is given: for one scope, or for all of them when `scope` is left out. */
export const roleGrantInputSchema = z
  .object({
    /** `module.resource.action`; which keys exist is checked by the use case. */
    permission: z.string().trim().min(1).max(100),
    scope: z.string().trim().min(1).max(100).optional(),
  })
  .meta({ id: "RoleGrantInput" });
export type RoleGrantInput = z.infer<typeof roleGrantInputSchema>;

const permissions = z.array(roleGrantInputSchema).max(500);

/**
 * A role as the admin roles screen shows it. A stored permission (or scope)
 * the code no longer declares is listed with `stale: true`: it grants
 * nothing, and saving the role without it removes it.
 */
export const roleSchema = z
  .object({
    key: z.string(),
    name: z.string(),
    /** One of the 7 roles every installation has. System roles are never deleted. */
    system: z.boolean(),
    /** Admin: holds every permission, has no stored ones, and is never edited. */
    grantsAll: z.boolean(),
    /** Accounts holding it, active and deactivated. */
    staffCount: z.int().nonnegative(),
    permissions: z.array(
      z.object({ permission: z.string(), scope: z.string().nullable(), stale: z.boolean() }),
    ),
    /** Send it back with an edit, so a change made since loading is not overwritten (DEC-0020). */
    version: z.int(),
  })
  .meta({ id: "Role" });
export type RoleView = z.infer<typeof roleSchema>;

export const createRoleSchema = z.object({ name, permissions }).meta({ id: "CreateRole" });
export type CreateRole = z.infer<typeof createRoleSchema>;

export const updateRoleSchema = z
  .object({ name, permissions, version: z.int().nonnegative() })
  .meta({ id: "UpdateRole" });
export type UpdateRole = z.infer<typeof updateRoleSchema>;
