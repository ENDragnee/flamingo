import { FEATURE_FLAG_KEYS, REALTIME_AREAS } from "@waldo/contracts";
import { describe, expect, it } from "vitest";
import {
  can,
  createStaffAccess,
  MODULES,
  permissionForScreen,
  permissionsForScreen,
  PERMISSIONS,
  screensFor,
  topicsFor,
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
      "venue.table.assign",
    ];
    const held = SYSTEM_ROLE_KEYS.flatMap((role) =>
      adminOnly.filter((key) => can(as(role), key)).map((key) => `${role} ${key}`),
    );
    expect(held).toEqual(adminOnly.map((key) => `admin ${key}`));
  });

  it("lets each station mark only its own items sold out, and the cashier both", () => {
    const soldOut = (role: SystemRoleKey) =>
      (["bar", "kitchen"] as const).filter((scope) =>
        can(as(role), "menu.item.mark-sold-out", { scope }),
      );
    expect(soldOut("bartender")).toEqual(["bar"]);
    expect(soldOut("kitchen")).toEqual(["kitchen"]);
    expect(soldOut("cashier")).toEqual(["bar", "kitchen"]);
    expect(soldOut("admin")).toEqual(["bar", "kitchen"]);
    expect(soldOut("waiter")).toEqual([]);
  });

  it("shows the menu to the roles that order or prepare, and not to the inn", () => {
    const viewers = SYSTEM_ROLE_KEYS.filter((role) => can(as(role), "menu.item.view"));
    expect(viewers).toEqual(["admin", "waiter", "cashier", "kitchen", "bartender"]);
  });

  it("gives each role the table service permissions of EPIC-03/D1", () => {
    const service = PERMISSIONS.map(({ key }) => key).filter(
      (key) => key.startsWith("service.") || key === "settings.day.open",
    );
    const held = (role: SystemRoleKey) =>
      service.flatMap((key) => {
        const declared = (PERMISSIONS as readonly StaffPermission[]).find((p) => p.key === key);
        const scopes = declared?.scopes ?? [undefined];
        return scopes
          .filter((scope) => can(as(role), key, scope === undefined ? {} : { scope }))
          .map((scope) => (scope === undefined ? key : `${key}:${scope}`));
      });
    expect(held("waiter")).toEqual([
      "service.bill.open",
      "service.bill.open-tab",
      "service.round.send",
      "service.ticket.serve",
      "service.call.attend",
    ]);
    expect(held("bartender")).toEqual([
      "service.bill.open-tab",
      "service.round.send",
      "service.ticket.advance:bar",
      "service.ticket.serve",
    ]);
    expect(held("cashier")).toEqual(["settings.day.open", "service.round.approve"]);
    expect(held("kitchen")).toEqual(["service.ticket.advance:kitchen"]);
    expect(held("front_desk")).toEqual([]);
    expect(held("housekeeping")).toEqual([]);
    expect(held("admin")).toHaveLength(service.length + 1);
  });

  it("lets a kitchen session advance kitchen tickets only, and no waiter approve a round", () => {
    const kitchen = as("kitchen");
    expect(can(kitchen, "service.ticket.advance", { scope: "kitchen" })).toBe(true);
    expect(can(kitchen, "service.ticket.advance", { scope: "bar" })).toBe(false);
    expect(can(as("waiter"), "service.round.approve")).toBe(false);
    expect(can(as("bartender"), "service.round.approve")).toBe(false);
  });

  it("gives each role the bill payment permissions of EPIC-04/D1", () => {
    const billing = PERMISSIONS.map(({ key }) => key).filter(
      (key) =>
        key.startsWith("billing.") ||
        key === "settings.day.close" ||
        key === "settings.payments.manage",
    );
    const held = (role: SystemRoleKey) => billing.filter((key) => can(as(role), key));
    expect(held("waiter")).toEqual(["billing.payment.take", "billing.adjustment.apply"]);
    expect(held("bartender")).toEqual(["billing.payment.take", "billing.adjustment.apply"]);
    expect(held("cashier")).toEqual([
      "billing.payment.take-any",
      "billing.adjustment.apply",
      "settings.day.close",
    ]);
    for (const role of ["kitchen", "front_desk", "housekeeping"] as const) {
      expect(held(role)).toEqual([]);
    }
    expect(held("admin")).toEqual(billing);
  });

  it("leaves approving, voiding, reviewing and the payment settings to admin", () => {
    const adminOnly: PermissionKey[] = [
      "billing.adjustment.approve",
      "billing.bill.void",
      "billing.payment.review",
      "settings.payments.manage",
    ];
    const held = SYSTEM_ROLE_KEYS.flatMap((role) =>
      adminOnly.filter((key) => can(as(role), key)).map((key) => `${role} ${key}`),
    );
    expect(held).toEqual(adminOnly.map((key) => `admin ${key}`));
    // Their screens (EPIC-04/D15) go with them.
    for (const path of ["/admin/payments", "/admin/payment-settings"]) {
      expect(SYSTEM_ROLE_KEYS.filter((role) => screensFor(as(role)).includes(path))).toEqual([
        "admin",
      ]);
    }
    // A waiter takes payment only on their own bills: `take-any` is the cashier's.
    expect(can(as("waiter"), "billing.payment.take-any")).toBe(false);
  });

  it("gives each role the lounge permissions of EPIC-05/D12", () => {
    const lounge = PERMISSIONS.map(({ key }) => key).filter((key) => key.startsWith("lounge."));
    const held = (role: SystemRoleKey) => lounge.filter((key) => can(as(role), key));
    const staff = ["lounge.reservation.view", "lounge.reservation.book", "lounge.reservation.seat"];
    expect(held("waiter")).toEqual(staff);
    expect(held("front_desk")).toEqual([...staff, "lounge.reservation.contact"]);
    for (const role of ["cashier", "kitchen", "bartender", "housekeeping"] as const) {
      expect(held(role)).toEqual([]);
    }
    expect(held("admin")).toEqual(lounge);
    // Only front desk (and admin) see the guest's phone; only admin sets the default length.
    const holders = (key: PermissionKey) => SYSTEM_ROLE_KEYS.filter((role) => can(as(role), key));
    expect(holders("lounge.reservation.contact")).toEqual(["admin", "front_desk"]);
    expect(holders("lounge.settings.manage")).toEqual(["admin"]);
  });

  it("refuses every lounge permission with module-off while the lounge flag is off", () => {
    const access = createStaffAccess();
    const off = new Set(FEATURE_FLAG_KEYS.filter((key) => key !== "lounge"));
    for (const role of ["admin", "waiter", "front_desk"] as const) {
      for (const { key } of PERMISSIONS.filter((p) => p.key.startsWith("lounge."))) {
        expect(access.check(as(role, { flags: off }), key)).toMatchObject({
          allowed: false,
          reason: "module-off",
        });
      }
    }
    expect(can(as("front_desk", { flags: off }), "inn.room.view")).toBe(true);
    // The Reservations screen goes with the flag (EPIC-05/D12).
    for (const role of ["admin", "waiter", "front_desk"] as const) {
      expect(screensFor(as(role))).toContain("/reservations");
      expect(screensFor(as(role, { flags: off }))).not.toContain("/reservations");
    }
    expect(topicsFor(as("front_desk", { flags: off }))).toEqual([
      "frontdesk",
      "requests",
      "user:u1",
    ]);
  });

  it("gives each role the inn permissions of EPIC-06/D22", () => {
    const inn = PERMISSIONS.map(({ key }) => key).filter((key) => key.startsWith("inn."));
    const held = (role: SystemRoleKey) => inn.filter((key) => can(as(role), key));
    expect(held("front_desk")).toEqual([
      "inn.room.view",
      "inn.booking.manage",
      "inn.room.out-of-order",
      "inn.folio.manage",
    ]);
    expect(held("housekeeping")).toEqual(["inn.room.clean", "inn.room.out-of-order"]);
    for (const role of ["waiter", "bartender", "cashier"] as const) {
      expect(held(role)).toEqual(["inn.folio.charge"]);
    }
    expect(held("kitchen")).toEqual([]);
    expect(held("admin")).toEqual(inn);
    const holders = (key: PermissionKey) => SYSTEM_ROLE_KEYS.filter((role) => can(as(role), key));
    expect(holders("inn.room.manage")).toEqual(["admin"]);
    expect(holders("inn.settings.manage")).toEqual(["admin"]);
    expect(
      SYSTEM_ROLE_KEYS.filter((role) => screensFor(as(role)).includes("/admin/rooms")),
    ).toEqual(["admin"]);
    // The phone and ID go with `inn.booking.manage`: front desk and admin only.
    expect(holders("inn.booking.manage")).toEqual(["admin", "front_desk"]);
  });

  it("refuses every inn permission with module-off while the inn flag is off", () => {
    const access = createStaffAccess();
    const off = new Set(FEATURE_FLAG_KEYS.filter((key) => key !== "inn"));
    const inn = PERMISSIONS.filter((p) => p.key.startsWith("inn."));
    expect(inn).toHaveLength(8);
    for (const role of SYSTEM_ROLE_KEYS) {
      for (const { key } of inn) {
        expect(access.check(as(role, { flags: off }), key)).toMatchObject({
          allowed: false,
          reason: "module-off",
        });
      }
    }
    // Charge to room goes with the flag; the waiter's own payments do not.
    expect(can(as("waiter", { flags: off }), "billing.payment.take")).toBe(true);
    expect(topicsFor(as("front_desk", { flags: off }))).toEqual(["lounge", "requests", "user:u1"]);
    expect(topicsFor(as("housekeeping", { flags: off }))).toEqual(["user:u1"]);
  });

  it("gives the reporting permissions to admin alone (EPIC-07/D2)", () => {
    const reporting = PERMISSIONS.map(({ key }) => key).filter((key) =>
      key.startsWith("reporting."),
    );
    expect(reporting).toEqual(["reporting.dashboard.view", "reporting.report.view"]);
    const holders = (key: PermissionKey) => SYSTEM_ROLE_KEYS.filter((role) => can(as(role), key));
    for (const key of reporting) expect(holders(key)).toEqual(["admin"]);
    // No grant: admin holds them through `*`.
    const granted = Object.values<SystemRole>(SYSTEM_ROLES)
      .flatMap(({ grants }) => (grants === "*" ? [] : grants))
      .filter(({ permission }) => permission.startsWith("reporting."));
    expect(granted).toEqual([]);
  });

  it("refuses the reporting permissions with module-off while the flag is off, not the audit log", () => {
    const access = createStaffAccess();
    const off = new Set(FEATURE_FLAG_KEYS.filter((key) => key !== "reporting"));
    const admin = as("admin", { flags: off });
    for (const key of ["reporting.dashboard.view", "reporting.report.view"] as const) {
      expect(access.check(admin, key)).toMatchObject({
        allowed: false,
        reason: "module-off",
      });
      expect(access.check(as("admin"), key)).toMatchObject({ allowed: true });
    }
    // The audit log is `staff`'s, a required module (EPIC-07/D2, spec "Reports switched off").
    expect(access.check(admin, "staff.audit.view")).toMatchObject({
      allowed: true,
    });
    // The screens go the same way.
    const reports = ["/admin/today", "/admin/reports"];
    expect(screensFor(as("admin"))).toEqual(expect.arrayContaining(reports));
    expect(screensFor(admin).filter((path) => reports.includes(path))).toEqual([]);
    expect(screensFor(admin)).toContain("/admin/audit");
  });

  it("gives the requests permissions to front desk, and the site to admin alone (EPIC-08/D8)", () => {
    const requests: PermissionKey[] = PERMISSIONS.map(({ key }) => key).filter((key) =>
      key.startsWith("requests."),
    );
    expect(requests).toEqual(["requests.request.view", "requests.request.handle"]);
    const holders = (key: PermissionKey) => SYSTEM_ROLE_KEYS.filter((role) => can(as(role), key));
    for (const key of requests) expect(holders(key)).toEqual(["admin", "front_desk"]);
    expect(holders("settings.site.manage")).toEqual(["admin"]);
    for (const role of ["waiter", "cashier"] as const) {
      const keys: PermissionKey[] = [...requests, "settings.site.manage"];
      expect(keys.filter((key) => can(as(role), key))).toEqual([]);
    }
    // Admin holds `settings.site.manage` through `*`: no role is granted it.
    const granted = Object.values<SystemRole>(SYSTEM_ROLES)
      .flatMap(({ grants }) => (grants === "*" ? [] : grants))
      .filter(({ permission }) => permission === "settings.site.manage");
    expect(granted).toEqual([]);
    const seen = (path: string) =>
      SYSTEM_ROLE_KEYS.filter((role) => screensFor(as(role)).includes(path));
    expect(seen("/requests")).toEqual(["admin", "front_desk"]);
    expect(seen("/admin/site")).toEqual(["admin"]);
  });

  it("refuses every requests permission with module-off while the requests flag is off", () => {
    const access = createStaffAccess();
    const off = new Set(FEATURE_FLAG_KEYS.filter((key) => key !== "requests"));
    const requests = PERMISSIONS.filter((p) => p.key.startsWith("requests."));
    for (const role of ["admin", "front_desk"] as const) {
      for (const { key } of requests) {
        expect(access.check(as(role, { flags: off }), key)).toMatchObject({
          allowed: false,
          reason: "module-off",
        });
      }
      expect(screensFor(as(role, { flags: off }))).not.toContain("/requests");
    }
    // The site settings are `settings`', which no flag switches off.
    expect(can(as("admin", { flags: off }), "settings.site.manage")).toBe(true);
    expect(screensFor(as("admin", { flags: off }))).toContain("/admin/site");
    // Front desk hears `requests` only while the flag is on, whatever inn and lounge say.
    expect(topicsFor(as("front_desk"))).toContain("requests");
    expect(topicsFor(as("front_desk", { flags: off }))).toEqual(["lounge", "frontdesk", "user:u1"]);
    const requestsOnly = new Set(["requests"] as const);
    expect(topicsFor(as("front_desk", { flags: requestsOnly }))).toEqual(["requests", "user:u1"]);
    for (const role of ["waiter", "cashier", "housekeeping"] as const) {
      expect(topicsFor(as(role))).not.toContain("requests");
    }
  });

  it("gives bar stock to the bartender, kitchen stock to the kitchen, the rest to admin (EPIC-09/D10)", () => {
    const stock: PermissionKey[] = PERMISSIONS.map(({ key }) => key).filter((key) =>
      key.startsWith("stock."),
    );
    expect(stock).toEqual([
      "stock.item.view",
      "stock.waste.record",
      "stock.delivery.receive",
      "stock.count.record",
      "stock.item.manage",
      "stock.recipe.manage",
    ]);
    const scoped = ["stock.item.view", "stock.waste.record"] as const;
    const heldIn = (role: SystemRoleKey, scope: string) =>
      scoped.filter((key) => can(as(role), key, { scope }));
    expect(heldIn("bartender", "bar")).toEqual(scoped);
    expect(heldIn("bartender", "kitchen")).toEqual([]);
    expect(heldIn("kitchen", "kitchen")).toEqual(scoped);
    expect(heldIn("kitchen", "bar")).toEqual([]);
    expect(heldIn("admin", "bar")).toEqual(scoped);
    expect(heldIn("admin", "kitchen")).toEqual(scoped);
    // Cashier tries the stock list: the waiter, cashier, front desk and housekeeping hold none.
    for (const role of ["waiter", "cashier", "front_desk", "housekeeping"] as const) {
      for (const scope of ["bar", "kitchen"]) expect(heldIn(role, scope)).toEqual([]);
      expect(stock.filter((key) => !scoped.includes(key as never) && can(as(role), key))).toEqual(
        [],
      );
    }
    const holders = (key: PermissionKey) => SYSTEM_ROLE_KEYS.filter((role) => can(as(role), key));
    for (const key of [
      "stock.delivery.receive",
      "stock.count.record",
      "stock.item.manage",
      "stock.recipe.manage",
    ] as const) {
      expect(holders(key)).toEqual(["admin"]);
    }
  });

  it("refuses every stock permission with module-off while the stock flag is off", () => {
    const access = createStaffAccess();
    const off = new Set(FEATURE_FLAG_KEYS.filter((key) => key !== "stock"));
    const stock = PERMISSIONS.filter((p) => p.key.startsWith("stock."));
    expect(stock).toHaveLength(6);
    for (const role of ["admin", "bartender", "kitchen"] as const) {
      for (const { key } of stock) {
        const scopes = (PERMISSIONS as readonly StaffPermission[]).find((p) => p.key === key)
          ?.scopes ?? [undefined];
        for (const scope of scopes) {
          expect(
            access.check(as(role, { flags: off }), key, scope === undefined ? {} : { scope }),
          ).toMatchObject({ allowed: false, reason: "module-off" });
        }
      }
    }
    // The menu's view, which servings left needs (D4), is not switched off.
    expect(can(as("waiter", { flags: off }), "menu.item.view")).toBe(true);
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
    expect(screensFor(as("kitchen"))).toEqual(["/station/kitchen", "/stock"]);
    expect(screensFor(as("bartender"))).toEqual(["/station/bar", "/stock"]);
  });

  it("opens /stock to the bartender, the kitchen and admin, listed once, while stock is on", () => {
    const seen = (overrides?: Partial<StaffActor>) =>
      SYSTEM_ROLE_KEYS.filter((role) => screensFor(as(role, overrides)).includes("/stock"));
    expect(seen().sort()).toEqual(["admin", "bartender", "kitchen"]);
    expect(screensFor(as("admin")).filter((path) => path === "/stock")).toHaveLength(1);
    expect(seen({ flags: new Set(FEATURE_FLAG_KEYS.filter((key) => key !== "stock")) })).toEqual(
      [],
    );
  });

  it("hides a switched-off module's screens from everyone, admin included", () => {
    expect(screensFor(as("admin"))).toContain("/rooms");
    expect(screensFor(as("admin", { flags: new Set() }))).not.toContain("/rooms");
    expect(screensFor(as("admin", { flags: new Set() }))).not.toContain("/admin/rooms");
    expect(screensFor(as("front_desk", { flags: new Set() }))).toEqual([]);
  });

  it("refuses every permission and screen of each switched-off module, admin included", () => {
    for (const [module, definition] of Object.entries(MODULES)) {
      if (!("flag" in definition)) continue;
      const off = new Set(FEATURE_FLAG_KEYS.filter((key) => key !== definition.flag));
      const admin = as("admin", { flags: off });
      for (const permission of PERMISSIONS.filter(({ key }) => key.startsWith(`${module}.`))) {
        expect(can(admin, permission.key)).toBe(false);
        for (const { path } of (permission as StaffPermission).screens ?? []) {
          expect(screensFor(admin)).not.toContain(path);
        }
      }
      expect(can(as("admin"), "staff.account.manage")).toBe(true);
      expect(can(admin, "staff.account.manage")).toBe(true);
    }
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

  it("names every scope that opens a screen", () => {
    expect(permissionsForScreen("/stock")).toEqual([
      { permission: "stock.item.view", scope: "bar" },
      { permission: "stock.item.view", scope: "kitchen" },
    ]);
    expect(permissionsForScreen("/admin/flags")).toEqual([
      { permission: "settings.feature-flag.manage" },
    ]);
    expect(permissionsForScreen("/nowhere")).toEqual([]);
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

describe("topicsFor", () => {
  it("lets each role listen only to its own areas and its own topic", () => {
    const topics = Object.fromEntries(SYSTEM_ROLE_KEYS.map((role) => [role, topicsFor(as(role))]));
    expect(topics.waiter).toEqual(["floor", "lounge", "user:u1"]);
    expect(topics.front_desk).toEqual(["lounge", "frontdesk", "requests", "user:u1"]);
    expect(topics.cashier).toEqual(["cashier", "user:u1"]);
    expect(topics.bartender).toEqual(["bar", "user:u1"]);
    expect(topics.kitchen).toEqual(["kitchen", "user:u1"]);
    expect(topics.admin).toEqual([...REALTIME_AREAS, "user:u1"]);
  });

  it("follows the role's grants, not its name", () => {
    const promoted = as("waiter", {
      grants: [{ permission: "service.round.approve" }],
    });
    expect(topicsFor(promoted)).toEqual(["cashier", "user:u1"]);
  });

  it("gives an account with a temporary password only its own topic", () => {
    expect(topicsFor(as("admin", { mustChangePassword: true }))).toEqual(["user:u1"]);
  });
});
