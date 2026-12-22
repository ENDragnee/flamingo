import { afterAll, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { auditEntries, createStaff, patch, post, signedInStaff } from "./helpers";

/**
 * "Admin cannot be locked out" (EPIC-01 staff-access spec, task 4.4 and 4.5).
 * This file starts with one admin, so it decides how many active admins exist.
 * The caller is a staff manager: a custom role that holds
 * `staff.account.manage`, so the own-account rule never applies to the admin.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

await db.role.create({
  data: {
    key: "manager",
    name: "Manager",
    permissions: { create: [{ permission: "staff.account.manage" }] },
  },
});
const manager = await signedInStaff("manager");
const only = await createStaff("admin", "only-admin@example.et");

const LAST_ADMIN = {
  error: {
    code: "forbidden",
    message: "Keep at least one active admin: this is the last one",
    details: { rule: "last-active-admin" },
  },
};
const version = async (id: string) =>
  (await db.user.findUniqueOrThrow({ where: { id }, select: { version: true } })).version;

describe("the last active admin", () => {
  it("cannot be moved to another role", async () => {
    const response = await patch(
      `/api/v1/staff/${only.id}`,
      { name: "Only", role: "waiter", version: await version(only.id) },
      manager.cookie,
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual(LAST_ADMIN);
    expect((await db.user.findUniqueOrThrow({ where: { id: only.id } })).role).toBe("admin");
    await vi.waitFor(async () => {
      expect(await auditEntries("auth.denied", manager.id)).toMatchObject([
        { metadata: { rule: "last-active-admin", permission: "staff.account.manage" } },
      ]);
    });
  });

  it("can still have their name changed", async () => {
    const response = await patch(
      `/api/v1/staff/${only.id}`,
      { name: "Only Admin", role: "admin", version: await version(only.id) },
      manager.cookie,
    );
    expect(response.status).toBe(200);
  });

  it("cannot be deactivated", async () => {
    const response = await post(`/api/v1/staff/${only.id}/deactivate`, {}, manager.cookie);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual(LAST_ADMIN);
    expect((await db.user.findUniqueOrThrow({ where: { id: only.id } })).banned).toBe(false);
  });

  it("counts only active admins: a deactivated second admin does not help", async () => {
    const second = await createStaff("admin", "second-admin@example.et");
    await db.user.update({ where: { id: second.id }, data: { banned: true } });
    const response = await post(`/api/v1/staff/${only.id}/deactivate`, {}, manager.cookie);
    expect(response.status).toBe(403);
    await db.user.update({ where: { id: second.id }, data: { banned: false } });
  });

  it("lets one of two admins go, but never both at once", async () => {
    const admins = await db.user.findMany({ where: { role: "admin", banned: false } });
    expect(admins).toHaveLength(2);
    const responses = await Promise.all(
      admins.map(({ id }) => post(`/api/v1/staff/${id}/deactivate`, {}, manager.cookie)),
    );
    expect(responses.map((r) => r.status).sort()).toEqual([200, 403]);
    expect(await db.user.count({ where: { role: "admin", banned: false } })).toBe(1);
  });
});
