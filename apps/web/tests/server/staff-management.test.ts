import { PERMISSIONS } from "@waldo/capabilities";
import type { StaffMember } from "@waldo/contracts";
import { afterAll, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { guard } from "@/server/auth";
import { db } from "@/server/db";
import { auditEntries, createStaff, get, patch, post, signedInStaff, signIn } from "./helpers";

/**
 * Staff management (FEATURE-0104) through the mounted `/api` route, against
 * a real database. The last-active-admin rule is in
 * `staff-admin-lockout.test.ts`, where the file controls how many admins exist.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const TEMPORARY = "temporary-passphrase";

const admin = await signedInStaff("admin", "boss@example.et");
// A second active admin, so the lock-out rule never applies in this file.
await createStaff("admin", "deputy@example.et");

async function body<T = StaffMember>(response: Response): Promise<T> {
  return ((await response.json()) as { data: T }).data;
}

const add = (input: Record<string, unknown>, cookie = admin.cookie) =>
  post("/api/v1/staff", { temporaryPassword: TEMPORARY, ...input }, cookie);

async function addWaiter(email: string, name = "Abebe") {
  const response = await add({ name, email, role: "waiter" });
  expect(response.status).toBe(201);
  return body(response);
}

describe("GET /api/v1/staff", () => {
  it("lists name, email, role and status, with no password or hash", async () => {
    await addWaiter("listed@example.et", "Listed");
    const response = await get("/api/v1/staff", admin.cookie);
    expect(response.status).toBe(200);
    const text = await response.text();
    const { data } = JSON.parse(text) as { data: StaffMember[] };

    expect(data.find((member) => member.email === "listed@example.et")).toEqual({
      id: expect.any(String),
      name: "Listed",
      email: "listed@example.et",
      role: { key: "waiter", name: "Waiter" },
      status: "active",
      mustChangePassword: true,
      version: 0,
    });
    for (const member of data) {
      expect(Object.keys(member).sort()).toEqual([
        "email",
        "id",
        "mustChangePassword",
        "name",
        "role",
        "status",
        "version",
      ]);
    }
    expect(text).not.toMatch(/"password"|hash/i);
    for (const { password } of await db.account.findMany({ select: { password: true } })) {
      expect(text).not.toContain(password);
    }
  });

  it("is refused to anyone without staff.account.manage", async () => {
    const waiter = await signedInStaff("waiter", "nosy@example.et");
    expect((await get("/api/v1/staff", waiter.cookie)).status).toBe(403);
  });
});

describe("POST /api/v1/staff", () => {
  it("adds an account that signs in with its temporary password and must change it", async () => {
    const response = await add({ name: "Sara", email: "Sara@Example.et", role: "cashier" });
    expect(response.status).toBe(201);
    const created = await body(response);
    expect(created).toMatchObject({
      email: "sara@example.et",
      role: { key: "cashier" },
      mustChangePassword: true,
    });

    const { status, cookie } = await signIn("sara@example.et", TEMPORARY);
    expect(status).toBe(200);
    const headers = new Headers({ cookie });
    await expect(guard.authorize(headers, "service.round.approve")).rejects.toMatchObject({
      decision: { rule: "password-change-required" },
    });
    await expect(guard.authorize(headers, "staff.own-password.change")).resolves.toBeTruthy();

    const entries = await auditEntries("staff.created", admin.id);
    expect(entries.filter(({ entityId }) => entityId === created.id)).toMatchObject([
      {
        entityType: "staff",
        entityId: created.id,
        before: null,
        after: { email: "sara@example.et", role: "cashier", status: "active" },
      },
    ]);
  });

  it("refuses an email that is already taken, in any case, and creates nothing", async () => {
    await addWaiter("taken@example.et");
    const count = await db.user.count();
    const response = await add({ name: "Copy", email: "TAKEN@example.et", role: "waiter" });

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: {
        code: "conflict",
        message: "This email is already taken",
        details: { fields: [{ field: "email", messages: ["This email is already taken"] }] },
      },
    });
    expect(await db.user.count()).toBe(count);
  });

  it("refuses a missing role and a role that does not exist, flagging the role field", async () => {
    const count = await db.user.count();
    for (const role of [undefined, "", "astronaut"]) {
      const response = await add({ name: "Nobody", email: "norole@example.et", role });
      expect(response.status).toBe(422);
      expect(await response.json()).toMatchObject({
        error: { code: "validation", details: { fields: [{ field: "role" }] } },
      });
    }
    expect(await db.user.count()).toBe(count);
  });

  it("refuses a short temporary password without echoing it", async () => {
    const response = await add({
      name: "Short",
      email: "short@example.et",
      role: "waiter",
      temporaryPassword: "abc",
    });
    expect(response.status).toBe(422);
    expect(await response.text()).not.toContain('abc"');
  });
});

describe("PATCH /api/v1/staff/{id}", () => {
  it("changes the role, which applies on that person's next request", async () => {
    const created = await addWaiter("promoted@example.et");
    await db.user.update({ where: { id: created.id }, data: { mustChangePassword: false } });
    const { cookie } = await signIn("promoted@example.et", TEMPORARY);
    const headers = new Headers({ cookie });
    await expect(guard.authorize(headers, "service.round.approve")).rejects.toMatchObject({
      decision: { reason: "not-granted" },
    });

    const response = await patch(
      `/api/v1/staff/${created.id}`,
      { name: "Abebe Kebede", role: "cashier", version: created.version },
      admin.cookie,
    );
    expect(response.status).toBe(200);
    expect(await body(response)).toMatchObject({
      name: "Abebe Kebede",
      role: { key: "cashier", name: "Cashier" },
      version: created.version + 1,
    });
    await expect(guard.authorize(headers, "service.round.approve")).resolves.toMatchObject({
      role: "cashier",
    });
    expect(await auditEntries("staff.role-changed", admin.id)).toMatchObject([
      {
        entityId: created.id,
        before: { name: "Abebe", role: "waiter" },
        after: { name: "Abebe Kebede", role: "cashier" },
      },
    ]);
  });

  it("refuses the second of two edits made from the same version", async () => {
    const created = await addWaiter("raced@example.et");
    const edit = (name: string) =>
      patch(
        `/api/v1/staff/${created.id}`,
        { name, role: "waiter", version: created.version },
        admin.cookie,
      );
    const responses = await Promise.all([edit("First"), edit("Second")]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    const loser = responses.find((r) => r.status === 409)!;
    expect(await loser.json()).toEqual({
      error: { code: "record_changed", message: "This record was already handled" },
    });
    expect(await auditEntries("staff.updated", admin.id)).toHaveLength(1);
  });

  it("refuses a role that does not exist and an unknown account", async () => {
    const created = await addWaiter("unchanged@example.et");
    const unknownRole = await patch(
      `/api/v1/staff/${created.id}`,
      { name: "x", role: "astronaut", version: 0 },
      admin.cookie,
    );
    expect(unknownRole.status).toBe(422);
    const unknownAccount = await patch(
      "/api/v1/staff/0193f6a0-0000-7000-8000-000000000000",
      { name: "x", role: "waiter", version: 0 },
      admin.cookie,
    );
    expect(unknownAccount.status).toBe(404);
  });
});

describe("deactivate and reactivate", () => {
  it("ends a signed-in waiter's access at once, and lets them back in", async () => {
    const created = await addWaiter("mid-shift@example.et");
    await db.user.update({ where: { id: created.id }, data: { mustChangePassword: false } });
    const { cookie } = await signIn("mid-shift@example.et", TEMPORARY);
    expect((await get("/api/v1/feature-flags/effective", cookie)).status).toBe(200);

    const response = await post(`/api/v1/staff/${created.id}/deactivate`, {}, admin.cookie);
    expect(response.status).toBe(200);
    expect(await body(response)).toMatchObject({ status: "deactivated" });

    const next = await get("/api/v1/feature-flags/effective", cookie);
    expect(next.status).toBe(401);
    expect(await next.json()).toMatchObject({ error: { code: "unauthenticated" } });
    const wrong = await signIn("mid-shift@example.et", "not-the-password");
    const banned = await signIn("mid-shift@example.et", TEMPORARY);
    expect([banned.status, banned.text]).toEqual([wrong.status, wrong.text]);

    const again = await post(`/api/v1/staff/${created.id}/deactivate`, {}, admin.cookie);
    expect(again.status).toBe(409);

    const back = await post(`/api/v1/staff/${created.id}/reactivate`, {}, admin.cookie);
    expect(back.status).toBe(200);
    expect(await body(back)).toMatchObject({ status: "active" });
    expect((await signIn("mid-shift@example.et", TEMPORARY)).status).toBe(200);

    expect(await auditEntries("staff.deactivated", admin.id)).toMatchObject([
      { entityId: created.id, before: { status: "active" }, after: { status: "deactivated" } },
    ]);
    expect(await auditEntries("staff.reactivated", admin.id)).toMatchObject([
      { entityId: created.id, before: { status: "deactivated" }, after: { status: "active" } },
    ]);
  });

  it("lets exactly one of two concurrent deactivations through", async () => {
    const created = await addWaiter("twice@example.et");
    const deactivate = () => post(`/api/v1/staff/${created.id}/deactivate`, {}, admin.cookie);
    const responses = await Promise.all([deactivate(), deactivate()]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await responses.find((r) => r.status === 409)!.json()).toEqual({
      error: { code: "record_changed", message: "This record was already handled" },
    });
  });

  it("refuses deactivating one's own account, and records the refusal", async () => {
    const response = await post(`/api/v1/staff/${admin.id}/deactivate`, {}, admin.cookie);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: {
        code: "forbidden",
        message: "You cannot do this to your own account",
        details: { rule: "own-account" },
      },
    });
    expect((await db.user.findUniqueOrThrow({ where: { id: admin.id } })).banned).toBe(false);
    await vi.waitFor(async () => {
      expect(await auditEntries("auth.denied", admin.id)).toMatchObject([
        { entityId: admin.id, metadata: { reason: "denied-by-rule", rule: "own-account" } },
      ]);
    });
  });
});

describe("POST /api/v1/staff/{id}/password-reset", () => {
  it("sets a temporary password that holds back everything but changing it", async () => {
    const created = await addWaiter("forgot@example.et");
    await db.user.update({ where: { id: created.id }, data: { mustChangePassword: false } });
    const old = await signIn("forgot@example.et", TEMPORARY);

    const response = await post(
      `/api/v1/staff/${created.id}/password-reset`,
      { temporaryPassword: "a-new-temporary-one" },
      admin.cookie,
    );
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).not.toContain("a-new-temporary-one");
    expect(JSON.parse(text)).toMatchObject({ data: { mustChangePassword: true } });

    // The old session and the old password no longer work.
    expect((await get("/api/v1/feature-flags/effective", old.cookie)).status).toBe(401);
    expect((await signIn("forgot@example.et", TEMPORARY)).status).toBe(401);

    const { status, cookie } = await signIn("forgot@example.et", "a-new-temporary-one");
    expect(status).toBe(200);
    const headers = new Headers({ cookie });
    const allowed: string[] = [];
    for (const { key } of PERMISSIONS) {
      await guard.authorize(headers, key).then(
        () => allowed.push(key),
        () => {},
      );
    }
    expect(allowed).toEqual(["staff.own-password.change"]);

    const [entry] = await auditEntries("staff.password-reset", admin.id);
    expect(entry).toMatchObject({
      entityId: created.id,
      before: { mustChangeAtSignIn: false },
      after: { mustChangeAtSignIn: true },
    });
    expect(JSON.stringify(entry)).not.toContain("a-new-temporary-one");
  });

  it("is refused on one's own account", async () => {
    const response = await post(
      `/api/v1/staff/${admin.id}/password-reset`,
      { temporaryPassword: "a-new-temporary-one" },
      admin.cookie,
    );
    expect(response.status).toBe(403);
  });
});
