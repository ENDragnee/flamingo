import { createAccess, type AccessOptions, type Principal, type Rule } from "@waldo/authz";
import { MODULES } from "./modules";
import { PERMISSIONS, type PermissionKey, type StaffPermission } from "./permissions";

/** A signed-in staff member, with everything a check needs already loaded. */
export interface StaffActor extends Principal {
  /** The feature flags that are on for them. */
  flags: ReadonlySet<string>;
  /** A temporary password is in use. */
  mustChangePassword: boolean;
}

/** Where a refused account with a temporary password changes it. */
export const CHANGE_PASSWORD_PATH = "/change-password";

/** Rules about the account itself. Core modules add theirs about records. */
const ACCOUNT_RULES: readonly Rule<StaffActor, PermissionKey>[] = [
  {
    name: "own-password",
    effect: "allow",
    permissions: ["staff.own-password.change"],
  },
  {
    name: "password-change-required",
    effect: "deny",
    permissions: "*",
    except: ["staff.own-password.change"],
    when: ({ principal }) => principal.mustChangePassword,
    refusal: {
      message: "Change your temporary password to continue",
      details: { redirectTo: CHANGE_PASSWORD_PATH },
    },
  },
];

/** Flamingo's access check over its modules, permissions and rules (DEC-0028). */
export function createStaffAccess(rules: readonly Rule<StaffActor, PermissionKey>[] = []) {
  return createAccess<StaffActor, PermissionKey>({
    modules: MODULES,
    permissions: PERMISSIONS,
    rules: [...ACCOUNT_RULES, ...rules],
    flagsOf: (actor) => actor.flags,
  });
}

const access = createStaffAccess();

/** May this staff member do it? For showing and hiding; the server checks through the guard. */
export function can(
  actor: StaffActor,
  permission: PermissionKey,
  options?: AccessOptions,
): boolean {
  return access.can(actor, permission, options);
}

/**
 * The paths of the staff screens this staff member may open, each once: a
 * screen one permission opens in several scopes (`/stock` in `bar` and
 * `kitchen`, EPIC-09/D10) is listed when any of them is held.
 */
export function screensFor(actor: StaffActor): string[] {
  const paths = screens()
    .filter(({ permission, scope }) =>
      access.can(actor, permission, scope === undefined ? {} : { scope }),
    )
    .map(({ path }) => path);
  return [...new Set(paths)];
}

/** A permission that opens a screen, in `scope` when only that scope does. */
export interface ScreenPermission {
  permission: PermissionKey;
  scope?: string;
}

/**
 * Everything that opens the screen at `path`, any one of which is enough:
 * `/stock` opens for `stock.item.view` in `bar` or in `kitchen`
 * (EPIC-09/D10). Empty when no permission names the screen.
 */
export function permissionsForScreen(path: string): ScreenPermission[] {
  return screens()
    .filter((screen) => screen.path === path)
    .map(({ permission, scope }) => ({ permission, ...(scope !== undefined && { scope }) }));
}

/**
 * The first permission that opens the screen at `path`, or `undefined` when
 * none names it. To decide who may open it, check `permissionsForScreen`.
 */
export function permissionForScreen(path: string): ScreenPermission | undefined {
  return permissionsForScreen(path)[0];
}

function screens(): { path: string; scope?: string; permission: PermissionKey }[] {
  return PERMISSIONS.flatMap((permission) =>
    ((permission as StaffPermission).screens ?? []).map((screen) => ({
      ...screen,
      permission: permission.key,
    })),
  );
}
