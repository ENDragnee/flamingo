import type { Resource, Rule } from "@waldo/authz";
import { ADMIN_ROLE, type PermissionKey, type StaffActor } from "@waldo/capabilities";

/** What a role-management call does to the role it names, for the rules below. */
export type RoleChange = "edit" | "delete";

/** The facts about a role that the rules test. The use case loads them. */
export interface RoleFacts {
  key: string;
  system: boolean;
  /** Accounts holding it, active and deactivated. */
  staffCount: number;
}

/** The access options for a check of `staff.role.manage` on one role. */
export function roleCheck(
  facts: RoleFacts,
  change: RoleChange,
): { resource: Resource; context: { change: RoleChange } } {
  return {
    resource: {
      kind: "role",
      id: facts.key,
      attributes: { system: facts.system, staffCount: facts.staffCount },
    },
    context: { change },
  };
}

const changeOf = (context: Readonly<Record<string, unknown>> | undefined) =>
  context?.["change"] as RoleChange | undefined;

/**
 * The rules about roles (EPIC-01 staff-access spec, "System roles" and "Role
 * management"). Like the account rules, they refuse admin too, and need the
 * facts from `roleCheck`.
 */
export const ROLE_ACCESS_RULES: readonly Rule<StaffActor, PermissionKey>[] = [
  {
    name: "admin-role",
    effect: "deny",
    permissions: ["staff.role.manage"],
    when: ({ resource, context }) =>
      resource?.kind === "role" && resource.id === ADMIN_ROLE && changeOf(context) !== undefined,
    refusal: {
      message: "The admin role holds every permission and cannot be changed",
      details: { rule: "admin-role" },
    },
  },
  {
    name: "system-role",
    effect: "deny",
    permissions: ["staff.role.manage"],
    when: ({ resource, context }) =>
      resource?.kind === "role" &&
      resource.attributes?.["system"] === true &&
      changeOf(context) === "delete",
    refusal: {
      message: "System roles cannot be deleted",
      details: { rule: "system-role" },
    },
  },
  {
    name: "role-in-use",
    effect: "deny",
    permissions: ["staff.role.manage"],
    when: ({ resource, context }) =>
      resource?.kind === "role" &&
      Number(resource.attributes?.["staffCount"] ?? 0) > 0 &&
      changeOf(context) === "delete",
    refusal: {
      message: "Staff hold this role: move them to another role first",
      details: { rule: "role-in-use" },
    },
  },
];
