import type { RealtimeEvent, RealtimeTopic, RoleView } from "@waldo/contracts";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { guard } from "@/server/auth";
import { db } from "@/server/db";
import { realtime } from "@/server/realtime";
import { ORIGIN, auditEntries, createStaff, get, patch, post, signedInStaff } from "./helpers";
import { DELETE } from "@/app/api/[[...route]]/route";

/**
 * Roles admin (FEATURE-0109 backend, 9.1, 9.2, 9.4, and the role part of 5.2)
 * through the mounted `/api` route, against a real database and the memory
 * realtime.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "roles-boss@example.et");

const heard: [RealtimeTopic, RealtimeEvent][] = [];
realtime.memory!.subscribe(["staff"], (topic, event) => heard.push([topic, event]));
beforeEach(() => {
  heard.length = 0;
});

async function data<T = RoleView>(response: Response): Promise<T> {
  return ((await response.json()) as { data: T }).data;
}
const remove = (key: string, cookie = admin.cookie) =>
  DELETE(
    new Request(`${ORIGIN}/api/v1/roles/${key}`, {
      method: "DELETE",
      headers: { origin: ORIGIN, cookie },
    }),
  );
const refusedBy = async (response: Response) =>
  ((await response.json()) as { error: { details?: { rule?: string } } }).error.details?.rule;

async function create(name: string, permissions: { permission: string; scope?: string }[] = []) {
  const response = await post("/api/v1/roles", { name, permissions }, admin.cookie);
  expect(response.status).toBe(201);
  return data(response);
}

describe("GET /api/v1/roles", () => {
  it("lists every role with system or custom, its staff count and its permissions", async () => {
    await createStaff("bartender", "roles-bar@example.et");
    const roles = await data<RoleView[]>(await get("/api/v1/roles", admin.cookie));

    expect(roles.filter((role) => role.system).map((role) => role.key)).toHaveLength(7);
    expect(roles.find((role) => role.key === "admin")).toMatchObject({
      system: true,
      grantsAll: true,
      permissions: [],
    });
    const bartender = roles.find((role) => role.key === "bartender")!;
    expect(bartender.staffCount).toBeGreaterThanOrEqual(1);
    // By permission, then scope (EPIC-02 added the menu grants, EPIC-03/D1 the service
    // ones, EPIC-04/D1 the billing ones, EPIC-06/D22 charge to room, EPIC-09/D10 bar stock).
    expect(bartender.permissions).toEqual([
      { permission: "billing.adjustment.apply", scope: null, stale: false },
      { permission: "billing.payment.take", scope: null, stale: false },
      { permission: "inn.folio.charge", scope: null, stale: false },
      { permission: "menu.item.mark-sold-out", scope: "bar", stale: false },
      { permission: "menu.item.view", scope: null, stale: false },
      { permission: "service.bill.open-tab", scope: null, stale: false },
      { permission: "service.round.send", scope: null, stale: false },
      { permission: "service.ticket.advance", scope: "bar", stale: false },
      { permission: "service.ticket.serve", scope: null, stale: false },
      { permission: "stock.item.view", scope: "bar", stale: false },
      { permission: "stock.waste.record", scope: "bar", stale: false },
    ]);
  });

  it("reports a stored permission or scope the code does not declare as stale", async () => {
    const role = await create("Stale holder", [{ permission: "service.bill.open" }]);
    await db.rolePermission.createMany({
      data: [
        { roleKey: role.key, permission: "service.gone.away", scope: null },
        { roleKey: role.key, permission: "service.ticket.advance", scope: "patio" },
      ],
    });
    const roles = await data<RoleView[]>(await get("/api/v1/roles", admin.cookie));
    expect(roles.find(({ key }) => key === role.key)!.permissions).toEqual([
      { permission: "service.bill.open", scope: null, stale: false },
      { permission: "service.gone.away", scope: null, stale: true },
      { permission: "service.ticket.advance", scope: "patio", stale: true },
    ]);
  });

  it("is refused to anyone without staff.role.manage", async () => {
    const waiter = await signedInStaff("waiter", "roles-nosy@example.et");
    expect((await get("/api/v1/roles", waiter.cookie)).status).toBe(403);
  });
});

describe("POST /api/v1/roles", () => {
  it("creates a custom role with scoped permissions, audited and signalled", async () => {
    const role = await create("Bar lead", [
      { permission: "service.ticket.advance", scope: "bar" },
      { permission: "service.round.approve" },
    ]);
    expect(role).toMatchObject({ key: "bar_lead", name: "Bar lead", system: false, version: 0 });
    expect(role.permissions.map(({ permission, scope }) => [permission, scope])).toEqual([
      ["service.round.approve", null],
      ["service.ticket.advance", "bar"],
    ]);

    const [entry] = (await auditEntries("role.created", admin.id)).filter(
      ({ entityId }) => entityId === "bar_lead",
    );
    expect(entry).toMatchObject({
      entityType: "role",
      before: null,
      after: {
        name: "Bar lead",
        system: false,
        permissions: ["service.round.approve", "service.ticket.advance:bar"],
      },
    });
    expect(heard).toEqual([["staff", { type: "role.changed", id: "bar_lead" }]]);
  });

  it("gives the role's holders its permissions from their next request", async () => {
    await create("Approver", [{ permission: "service.round.approve" }]);
    const holder = await signedInStaff("approver", "roles-approver@example.et");
    await db.user.update({ where: { id: holder.id }, data: { mustChangePassword: false } });
    await expect(guard.authorize(holder.headers, "service.round.approve")).resolves.toBeTruthy();
  });

  it("refuses an undeclared permission or scope, and a taken name in any case", async () => {
    const unknown = await post(
      "/api/v1/roles",
      {
        name: "Bad",
        permissions: [
          { permission: "service.nothing.here" },
          { permission: "service.ticket.advance", scope: "patio" },
          { permission: "service.bill.open", scope: "bar" },
        ],
      },
      admin.cookie,
    );
    expect(unknown.status).toBe(422);
    expect(await unknown.json()).toMatchObject({
      error: {
        details: {
          fields: [
            {
              field: "permissions",
              messages: [
                "No such permission: service.nothing.here",
                "service.ticket.advance has no scope patio",
                "service.bill.open has no scope bar",
              ],
            },
          ],
        },
      },
    });

    const taken = await post("/api/v1/roles", { name: "WAITER", permissions: [] }, admin.cookie);
    expect(taken.status).toBe(409);
    expect(heard).toEqual([]);
  });
});

describe("PATCH /api/v1/roles/{key}", () => {
  it("replaces the permissions, audits before and after, and signals", async () => {
    const role = await create("Runner", [{ permission: "service.bill.open" }]);
    heard.length = 0;
    const response = await patch(
      `/api/v1/roles/${role.key}`,
      {
        name: "Floor runner",
        permissions: [{ permission: "service.round.approve" }],
        version: role.version,
      },
      admin.cookie,
    );
    expect(response.status).toBe(200);
    expect(await data(response)).toMatchObject({
      name: "Floor runner",
      version: 1,
      permissions: [{ permission: "service.round.approve", scope: null, stale: false }],
    });

    const [entry] = (await auditEntries("role.updated", admin.id)).filter(
      ({ entityId }) => entityId === role.key,
    );
    expect(entry).toMatchObject({
      before: { name: "Runner", permissions: ["service.bill.open"] },
      after: { name: "Floor runner", permissions: ["service.round.approve"] },
    });
    expect(heard).toEqual([["staff", { type: "role.changed", id: role.key }]]);
  });

  it("takes a permission away from the role's holders on their next request", async () => {
    const role = await create("Cash runner", [{ permission: "service.round.approve" }]);
    const holder = await signedInStaff(role.key, "roles-cash-runner@example.et");
    await db.user.update({ where: { id: holder.id }, data: { mustChangePassword: false } });
    await expect(guard.authorize(holder.headers, "service.round.approve")).resolves.toBeTruthy();
    const holderHeard: RealtimeEvent[] = [];
    const stop = realtime.memory!.subscribe([`user:${holder.id}`], (_topic, event) =>
      holderHeard.push(event),
    );

    const response = await patch(
      `/api/v1/roles/${role.key}`,
      { name: role.name, permissions: [], version: role.version },
      admin.cookie,
    );
    expect(response.status).toBe(200);
    await expect(guard.authorize(holder.headers, "service.round.approve")).rejects.toMatchObject({
      decision: { allowed: false },
    });
    // The holder's own open screens hear it on their topic, and refresh (9.6).
    await vi.waitFor(() => expect(holderHeard).toEqual([{ type: "role.changed", id: role.key }]));
    stop();
  });

  it("refuses to edit the admin role", async () => {
    const response = await patch(
      "/api/v1/roles/admin",
      { name: "Admin", permissions: [{ permission: "service.bill.open" }], version: 0 },
      admin.cookie,
    );
    expect(response.status).toBe(403);
    expect(await refusedBy(response)).toBe("admin-role");
    expect(await db.rolePermission.count({ where: { roleKey: "admin" } })).toBe(0);
    expect(heard).toEqual([]);
  });

  it("refuses a stale version with record_changed and changes nothing", async () => {
    const role = await create("Stale editor");
    const response = await patch(
      `/api/v1/roles/${role.key}`,
      { name: "Overwritten", permissions: [], version: role.version + 3 },
      admin.cookie,
    );
    expect(response.status).toBe(409);
    expect((await db.role.findUniqueOrThrow({ where: { key: role.key } })).name).toBe(
      "Stale editor",
    );
  });

  it("answers not_found for no such role", async () => {
    const response = await patch(
      "/api/v1/roles/nobody",
      { name: "X", permissions: [], version: 0 },
      admin.cookie,
    );
    expect(response.status).toBe(404);
  });
});

describe("DELETE /api/v1/roles/{key}", () => {
  it("deletes a custom role no account holds, audited and signalled", async () => {
    const role = await create("Temporary", [{ permission: "service.bill.open" }]);
    heard.length = 0;
    const response = await remove(role.key);
    expect(response.status).toBe(200);
    expect(await db.role.count({ where: { key: role.key } })).toBe(0);

    const [entry] = (await auditEntries("role.deleted", admin.id)).filter(
      ({ entityId }) => entityId === role.key,
    );
    expect(entry).toMatchObject({
      before: { name: "Temporary", permissions: ["service.bill.open"] },
      after: null,
    });
    expect(heard).toEqual([["staff", { type: "role.changed", id: role.key }]]);
  });

  it("refuses while an account holds it, deactivated ones included", async () => {
    const role = await create("Held");
    const holder = await createStaff(role.key, "roles-held@example.et");
    await db.user.update({ where: { id: holder.id }, data: { banned: true } });
    heard.length = 0;

    const response = await remove(role.key);
    expect(response.status).toBe(403);
    expect(await refusedBy(response)).toBe("role-in-use");
    expect(await db.role.count({ where: { key: role.key } })).toBe(1);
    expect(heard).toEqual([]);
  });

  it("refuses every system role, held or not", async () => {
    for (const key of ["admin", "waiter", "cashier", "kitchen", "bartender", "front_desk"]) {
      const response = await remove(key);
      expect(response.status).toBe(403);
      expect(["admin-role", "system-role"]).toContain(await refusedBy(response));
    }
    const housekeeping = await remove("housekeeping");
    expect(await refusedBy(housekeeping)).toBe("system-role");
    expect(await db.role.count({ where: { system: true } })).toBe(7);
  });
});
