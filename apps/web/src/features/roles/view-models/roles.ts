import type { Role, RoleGrantInput } from "@waldo/api-client";
import { MODULES, PERMISSIONS, type ModuleKey } from "@waldo/capabilities";
import { refusalOf as sharedRefusalOf, type Refusal } from "@/shared/api-refusal";

export type { Refusal } from "@/shared/api-refusal";

/** A permission as the editor offers it. */
export interface PermissionChoice {
  key: string;
  name: string;
  /** The scopes it can be limited to; empty when it has none. */
  scopes: readonly string[];
}

/** One module's permissions, under the module's name. */
export interface ModuleGroup {
  module: ModuleKey;
  name: string;
  /** The module's feature flag; `undefined` for a required module, always on. */
  flag: string | undefined;
  permissions: PermissionChoice[];
}

/** Held by everyone through the `own-password` rule, never through a role (ARCH-005). */
const HELD_BY_EVERYONE = new Set(["staff.own-password.change"]);

/** Every permission a role can hold, grouped by module in the catalog's order (DEC-0028). */
export function moduleGroups(): ModuleGroup[] {
  return (Object.keys(MODULES) as ModuleKey[])
    .map((module) => {
      const definition = MODULES[module];
      return {
        module,
        name: definition.name,
        flag: "flag" in definition ? definition.flag : undefined,
        permissions: PERMISSIONS.filter(
          (permission) =>
            permission.key.startsWith(`${module}.`) && !HELD_BY_EVERYONE.has(permission.key),
        ).map((permission) => ({
          key: permission.key,
          name: permission.name,
          scopes: "scopes" in permission ? permission.scopes : [],
        })),
      };
    })
    .filter((group) => group.permissions.length > 0);
}

/** What a role holds of one permission: every scope, or only some. */
export interface Grant {
  /** Every scope (or the permission has none). */
  all: boolean;
  /** The scopes held when not `all`. */
  scopes: string[];
}

/** What the role editor holds. */
export interface RoleForm {
  name: string;
  grants: Readonly<Record<string, Grant>>;
  /** The version loaded, sent back for the version check; `null` for a new role. */
  version: number | null;
}

/** A grant the role holds that the code no longer declares: its permission or its scope is gone. */
export interface StaleGrant {
  permission: string;
  scope: string | null;
}

export const EMPTY_ROLE_FORM: RoleForm = { name: "", grants: {}, version: null };

/** The editor for `role`, without its stale grants (they cannot be saved). */
export function formFromRole(role: Role): RoleForm {
  const grants: Record<string, Grant> = {};
  for (const { permission, scope, stale } of role.permissions) {
    if (stale) continue;
    const current = grants[permission];
    if (scope === null) grants[permission] = { all: true, scopes: [] };
    else if (!current?.all) {
      grants[permission] = { all: false, scopes: [...(current?.scopes ?? []), scope] };
    }
  }
  return { name: role.name, grants, version: role.version };
}

/** The grants of `role` the code no longer declares. */
export function staleGrants(role: Role): StaleGrant[] {
  return role.permissions
    .filter(({ stale }) => stale)
    .map(({ permission, scope }) => ({ permission, scope }));
}

/** What `POST` and `PATCH /api/v1/roles` take for the form's grants, in catalog order. */
export function grantsFromForm(form: RoleForm): RoleGrantInput[] {
  const order = PERMISSIONS.map(({ key }) => key) as string[];
  return Object.entries(form.grants)
    .sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
    .flatMap(([permission, grant]) =>
      grant.all
        ? [{ permission }]
        : [...grant.scopes].sort().map((scope) => ({ permission, scope })),
    );
}

/** The form with `permission` held (every scope) or not. */
export function togglePermission(form: RoleForm, permission: string, held: boolean): RoleForm {
  const grants = { ...form.grants };
  if (held) grants[permission] = { all: true, scopes: [] };
  else delete grants[permission];
  return { ...form, grants };
}

/**
 * The form with `permission` limited as picked: `"all"` for every scope, or
 * one scope switched on or off. Switching off the last scope leaves it held
 * for every scope, never for none.
 */
export function pickScope(
  form: RoleForm,
  permission: string,
  pick: { all: true } | { scope: string; held: boolean },
): RoleForm {
  const current = form.grants[permission] ?? { all: true, scopes: [] };
  let next: Grant;
  if ("all" in pick) next = { all: true, scopes: [] };
  else {
    const scopes = new Set(current.all ? [] : current.scopes);
    if (pick.held) scopes.add(pick.scope);
    else scopes.delete(pick.scope);
    next = scopes.size === 0 ? { all: true, scopes: [] } : { all: false, scopes: [...scopes] };
  }
  return { ...form, grants: { ...form.grants, [permission]: next } };
}

/** How many permissions the role holds, as the list says it. */
export function permissionSummary(role: Role): string {
  if (role.grantsAll) return "Every permission";
  const count = new Set(role.permissions.map(({ permission }) => permission)).size;
  return `${count} ${count === 1 ? "permission" : "permissions"}`;
}

/** What is wrong with the form before it is saved, or `null`. The server checks again. */
export function roleFormProblem(form: RoleForm): string | null {
  return form.name.trim() ? null : NAME_MISSING;
}

export const NAME_MISSING = "Enter a name";
export const CHANGED_ELSEWHERE =
  "Someone else changed this role since the page loaded. Reload the page to see it.";
export const NO_SUCH_ROLE = "This role no longer exists.";

/** The refusal for a role call that failed: the rules (`admin-role`, `system-role`, `role-in-use`) in the server's words. */
export function refusalOf(error: unknown): Refusal {
  return sharedRefusalOf(error, { changedElsewhere: CHANGED_ELSEWHERE, notFound: NO_SUCH_ROLE });
}
