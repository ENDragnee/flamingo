import { FEATURE_FLAG_KEYS } from "@waldo/contracts";
import { describe, expect, it } from "vitest";
import {
  can,
  createStaffAccess,
  MODULES,
  permissionForScreen,
  PERMISSIONS,
  screensFor,
  SYSTEM_ROLE_KEYS,
  SYSTEM_ROLES,
  type PermissionKey,
  type StaffActor,
  type StaffPermission,
  type SystemRole,
  type SystemRoleKey,
} from "./index";

const as = (role: SystemRoleKey, overrides: Partial<StaffActor> = {}): StaffActor => ({
  id: "u1",
  role,
  grants: SYSTEM_ROLES[role].grants,
  flags: new Set(FEATURE_FLAG_KEYS),
  mustChangePassword: false,
  ...overrides,
});

describe("MODULES", () => {
  it("keeps the required modules free of flags", () => {
    const required = Object.entries(MODULES).filter(([, module]) => !("flag" in module));
    expect(required.map(([key]) => key)).toEqual([
      "staff",
      "settings",
      "menu",
      "venue",
      "service",
      "billing",
    ]);
  });
});

describe("SYSTEM_ROLES", () => {
  it("gives every role a screen", () => {
    expect(SYSTEM_ROLE_KEYS.filter((role) => screensFor(as(role)).length === 0)).toEqual([]);
  });

  it("gives the admin-only permissions to admin alone", () => {
    const adminOnly: PermissionKey[] = [
      "staff.account.manage",
      "staff.role.manage",
      "staff.audit.view",
      "settings.feature-flag.manage",
      "menu.item.manage",
      "venue.table.manage",
    ];
    const held = SYSTEM_ROLE_KEYS.flatMap((role) =>
      adminOnly.filter((key) => can(as(role), key)).map((key) => `${role} ${key}`),
    );
    expect(held).toEqual(adminOnly.map((key) => `admin ${key}`));
  });

  it("grants only scopes the permission declares", () => {
    const scopesOf = (key: string) =>
      (PERMISSIONS as readonly StaffPermission[]).find((p) => p.key === key)?.scopes ?? [];
    const undeclared = Object.values<SystemRole>(SYSTEM_ROLES)
      .flatMap(({ grants }) => (grants === "*" ? [] : grants))
      .filter(({ permission, scope }) => scope && !scopesOf(permission).includes(scope));
    expect(undeclared).toEqual([]);
  });
});

describe("screensFor", () => {
  it("shows a station only to the role that holds its scope", () => {
    expect(screensFor(as("kitchen"))).toEqual(["/station/kitchen"]);
    expect(screensFor(as("bartender"))).toEqual(["/station/bar"]);
  });

  it("hides a switched-off module's screens from everyone, admin included", () => {
    expect(screensFor(as("admin"))).toContain("/rooms");
    expect(screensFor(as("admin", { flags: new Set() }))).not.toContain("/rooms");
    expect(screensFor(as("front_desk", { flags: new Set() }))).toEqual([]);
  });

  it("names the permission behind each screen", () => {
    expect(permissionForScreen("/station/bar")).toEqual({
      permission: "service.ticket.advance",
      scope: "bar",
    });
    expect(permissionForScreen("/admin/flags")).toEqual({
      permission: "settings.feature-flag.manage",
    });
    expect(permissionForScreen("/nowhere")).toBeUndefined();
  });
});

describe("a temporary password", () => {
  const access = createStaffAccess();
  const admin = as("admin", { mustChangePassword: true });

  it("refuses every permission but changing it, and says where", () => {
    const allowed = PERMISSIONS.map(({ key }) => key).filter((key) => access.can(admin, key));
    expect(allowed).toEqual(["staff.own-password.change"]);
    expect(access.check(admin, "staff.audit.view")).toMatchObject({
      rule: "password-change-required",
      refusal: { details: { redirectTo: "/change-password" } },
    });
    expect(screensFor(admin)).toEqual([]);
  });

  it("is anyone's to change", () => {
    expect(can(as("housekeeping"), "staff.own-password.change")).toBe(true);
  });
});
