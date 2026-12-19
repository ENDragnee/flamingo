import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements } from "better-auth/plugins/admin/access";

/**
 * What Better Auth's admin endpoints (create user, ban, set role, set
 * password, list and revoke sessions) allow each role. This governs only
 * those endpoints; what a role may do in the app is `@waldo/authz`'s job.
 */
export interface AccountAccessOptions<Role extends string> {
  /** Every role an account can have. */
  roles: readonly Role[];
  /** The roles that manage accounts. Every other role gets no admin endpoint. */
  managerRoles: readonly Role[];
}

/**
 * The admin statements without impersonation: a manager can do everything
 * to an account except sign in as it.
 */
const ac = createAccessControl(defaultStatements);

const managerAc = ac.newRole({
  user: adminAc.statements.user.filter((action) => action !== "impersonate"),
  session: [...adminAc.statements.session],
});

const staffAc = ac.newRole({ user: [], session: [] });

export function createAccountAccess<Role extends string>(options: AccountAccessOptions<Role>) {
  const unknown = options.managerRoles.filter((role) => !options.roles.includes(role));
  if (unknown.length) throw new Error(`Manager roles that are not roles: ${unknown.join(", ")}`);
  if (!options.managerRoles.length) throw new Error("At least one role must manage accounts");

  const roles = Object.fromEntries(
    options.roles.map((role) => [role, options.managerRoles.includes(role) ? managerAc : staffAc]),
  ) as Record<Role, typeof managerAc>;

  return { ac, roles, adminRoles: [...options.managerRoles] };
}
