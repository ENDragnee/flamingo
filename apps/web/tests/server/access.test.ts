import { PERMISSIONS, SYSTEM_ROLES, type SystemRole } from "@waldo/capabilities";
import type { RoleView } from "@waldo/contracts";
import { afterAll, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { guard } from "@/server/auth";
import { db } from "@/server/db";
import {
  auditEntries,
  createStaff,
  get,
  PASSWORD,
  patch,
  post,
  putFlag,
  signedInStaff,
  signIn,
} from "./helpers";

/** Roles, modules and rules on real requests (FEATURE-0103, FEATURE-0108 task 8.4). */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const status = async (response: Promise<Response>) => (await response).status;

describe("the seeded roles", () => {
  it("match SYSTEM_ROLES", async () => {
    const rows = await db.role.findMany({
      where: { system: true },
      include: { permissions: true },
    });
    const stored = Object.fromEntries(
      rows.map(({ key, name, permissions }) => [
        key,
        { name, grants: new Set(permissions.map((p) => `${p.permission}:${p.scope ?? ""}`)) },
      ]),
    );
    const declared = Object.fromEntries(
      Object.entries(SYSTEM_ROLES).map(([key, { name, grants }]: [string, SystemRole]) => [
        key,
        {
          name,
          grants: new Set(
            grants === "*" ? [] : grants.map((g) => `${g.permission}:${g.scope ?? ""}`),
          ),
        },
      ]),
    );
    expect(stored).toEqual(declared);
  });
});

describe("a change to access", () => {
  it("applies to the next request when a role is edited", async () => {
    const admin = await signedInStaff("admin", "role-editor@example.et");
    const { headers } = await signedInStaff("cashier", "edited@example.et");
    const approve = () => guard.authorize(headers, "service.round.approve");
    await expect(approve()).resolves.toMatchObject({ role: "cashier", roleName: "Cashier" });

    // Through the roles API, which clears the cached role once it has committed.
    const editCashier = async (keep: (permission: string) => boolean, extra: string[] = []) => {
      const roles = (await (await get("/api/v1/roles", admin.cookie)).json()) as {
        data: RoleView[];
      };
      const cashier = roles.data.find(({ key }) => key === "cashier")!;
      const permissions = [
        ...cashier.permissions
          .filter(({ permission }) => keep(permission))
          .map(({ permission, scope }) =>
            scope === null ? { permission } : { permission, scope },
          ),
        ...extra.map((permission) => ({ permission })),
      ];
      const body = { name: cashier.name, permissions, version: cashier.version };
      expect((await patch("/api/v1/roles/cashier", body, admin.cookie)).status).toBe(200);
    };
    await editCashier((permission) => permission !== "service.round.approve");
    await expect(approve()).rejects.toMatchObject({ decision: { reason: "not-granted" } });
    await editCashier(() => true, ["service.round.approve"]);
    await expect(approve()).resolves.toBeTruthy();
  });

  it("applies to the next request when a module is switched, admin included", async () => {
    const admin = await signedInStaff("admin", "switcher@example.et");
    const desk = await signedInStaff("front_desk", "desk@example.et");
    const seeRooms = (headers: Headers) => guard.authorize(headers, "inn.room.view");
    await expect(seeRooms(desk.headers)).resolves.toBeTruthy();

    expect(await status(putFlag("inn", { defaultValue: false }, admin.cookie))).toBe(200);
    for (const { headers } of [desk, admin]) {
      await expect(seeRooms(headers)).rejects.toMatchObject({
        decision: { reason: "module-off", module: "inn" },
      });
    }
    expect(await status(putFlag("inn", { defaultValue: true, version: 0 }, admin.cookie))).toBe(
      200,
    );
    await expect(seeRooms(desk.headers)).resolves.toBeTruthy();
  });

  it("ignores a stored permission the code no longer declares, and logs it once", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await db.role.create({
      data: {
        key: "old",
        name: "Old",
        permissions: {
          create: [{ permission: "service.bill.shred" }, { permission: "inn.room.view" }],
        },
      },
    });
    const { headers } = await signedInStaff("old");
    await expect(guard.authorize(headers, "inn.room.view")).resolves.toBeTruthy();
    await guard.identify(headers);
    expect(warn.mock.calls.filter(([text]) => String(text).includes("shred"))).toHaveLength(1);
    warn.mockRestore();
  });
});

describe("an admin-only action called with a waiter's session", () => {
  it("is refused, changes nothing and is written to the audit log", async () => {
    const waiter = await signedInStaff("waiter", "direct@example.et");
    const response = await putFlag("stock", { defaultValue: true }, waiter.cookie);

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: { code: "forbidden", message: "You do not have permission to do this" },
    });
    expect(await db.featureFlag.count({ where: { key: "stock" } })).toBe(0);
    expect(await auditEntries("feature-flag.changed", waiter.id)).toEqual([]);

    const [entry] = await vi.waitFor(async () => {
      const entries = await auditEntries("auth.denied", waiter.id);
      expect(entries).toHaveLength(1);
      return entries;
    });
    expect(entry).toMatchObject({
      entityType: "request",
      outcome: "denied",
      category: "security",
      metadata: {
        permission: "settings.feature-flag.manage",
        module: "settings",
        reason: "not-granted",
        rule: null,
      },
    });
  });
});

describe("a temporary password", () => {
  it("holds back everything but changing it, then lets the account work", async () => {
    const user = await createStaff("admin", "temporary@example.et");
    await db.user.update({ where: { id: user.id }, data: { mustChangePassword: true } });
    const { cookie } = await signIn(user.email);
    const headers = new Headers({ cookie });

    const refused = await get("/api/v1/feature-flags", cookie);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({
      error: {
        code: "forbidden",
        message: "Change your temporary password to continue",
        details: { redirectTo: "/change-password" },
      },
    });
    const allowed: string[] = [];
    for (const { key } of PERMISSIONS) {
      await guard.authorize(headers, key).then(
        () => allowed.push(key),
        () => {},
      );
    }
    expect(allowed).toEqual(["staff.own-password.change"]);

    const change = (newPassword: string) =>
      post("/api/auth/change-password", { currentPassword: PASSWORD, newPassword }, cookie);
    expect(await status(change(PASSWORD))).toBe(400);
    expect(await status(change("short"))).toBe(400);
    expect(await status(get("/api/v1/feature-flags", cookie))).toBe(403);

    expect(await status(change("my-own-passphrase"))).toBe(200);
    expect(await status(get("/api/v1/feature-flags", cookie))).toBe(200);
  });
});

describe("PUT /api/v1/feature-flags/{key}", () => {
  it("turns stock on for bartenders only, audited with the values before and after", async () => {
    const admin = await signedInStaff("admin", "flags@example.et");
    const target = { targetType: "role", subjectId: "bartender", value: true } as const;
    const saved = await putFlag("stock", { targets: [target] }, admin.cookie);
    expect(await saved.json()).toMatchObject({
      data: { key: "stock", stored: { version: 0, targets: [target] } },
    });

    const stockFor: Record<string, boolean | undefined> = {};
    for (const role of ["bartender", "kitchen", "admin"]) {
      const { cookie } = await signedInStaff(role, `stock-${role}@example.et`);
      const response = await get("/api/v1/feature-flags/effective", cookie);
      const { data } = (await response.json()) as { data: { key: string; enabled: boolean }[] };
      stockFor[role] = data.find((flag) => flag.key === "stock")?.enabled;
    }
    expect(stockFor).toEqual({ bartender: true, kitchen: false, admin: false });

    expect(await auditEntries("feature-flag.changed", admin.id)).toMatchObject([
      { entityId: "stock", before: null, after: { targets: [target] }, actorLabel: "flags" },
    ]);
  });

  it("refuses the second of two people saving the same version", async () => {
    const { cookie } = await signedInStaff("admin", "racer@example.et");
    const first = () => putFlag("lounge", {}, cookie);
    expect((await Promise.all([status(first()), status(first())])).sort()).toEqual([200, 409]);
    const next = () => putFlag("lounge", { version: 0 }, cookie);
    expect((await Promise.all([status(next()), status(next())])).sort()).toEqual([200, 409]);
  });

  it("refuses a target that does not exist and saves nothing", async () => {
    const { cookie } = await signedInStaff("admin", "typo@example.et");
    const response = await putFlag(
      "reporting",
      {
        targets: [
          { targetType: "role", subjectId: "astronaut", value: true },
          { targetType: "user", subjectId: "not-an-id", value: true },
        ],
      },
      cookie,
    );
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      error: {
        details: {
          fields: [{ field: "targets.0.subjectId" }, { field: "targets.1.subjectId" }],
        },
      },
    });
    expect(await db.featureFlag.count({ where: { key: "reporting" } })).toBe(0);
  });
});
