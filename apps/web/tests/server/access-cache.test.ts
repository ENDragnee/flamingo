import { createDisabledRedis } from "@waldo/redis";
import { afterAll, describe, expect, it } from "vitest";
import { env } from "@/env";
import { createAccessCache } from "@/server/access-cache";
import { audit } from "@/server/audit";
import { accessCache, guard } from "@/server/auth";
import { db } from "@/server/db";
import { post, signedInStaff } from "./helpers";

/**
 * The cached role and flags the guard reads (ARCH-005 §3, ARCH-006 §4).
 * The table edits here bypass the use cases on purpose: with Redis on the
 * guard keeps serving the cached copy until it is cleared, and with Redis
 * off it reads every change at once.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const cached = env.REDIS_ENABLED;

/** `allowed`, or the reason the guard refused. */
const outcome = (check: Promise<unknown>) =>
  check.then(
    () => "allowed",
    (error: { decision?: { reason?: string } }) => error.decision?.reason,
  );

describe("the cached role", () => {
  it("is served until the role is cleared", async () => {
    const { headers } = await signedInStaff("cashier", "cache-cashier@example.et");
    const approve = () => guard.authorize(headers, "service.round.approve");
    await expect(approve()).resolves.toBeTruthy();

    const grant = { roleKey: "cashier", permission: "service.round.approve" };
    await db.rolePermission.deleteMany({ where: grant });
    expect(await outcome(approve())).toBe(cached ? "allowed" : "not-granted");

    await accessCache.invalidation.invalidate({ kind: "role", key: "cashier" });
    await expect(approve()).rejects.toMatchObject({ decision: { reason: "not-granted" } });

    await db.rolePermission.create({ data: grant });
    await accessCache.invalidation.invalidate({ kind: "role", key: "cashier" });
    await expect(approve()).resolves.toBeTruthy();
  });
});

describe("the cached flags", () => {
  it("are served until the flags are cleared", async () => {
    const { headers } = await signedInStaff("front_desk", "cache-desk@example.et");
    const seeRooms = () => guard.authorize(headers, "inn.room.view");
    await expect(seeRooms()).resolves.toBeTruthy();

    await db.featureFlag.create({ data: { key: "inn", enabled: true, defaultValue: false } });
    expect(await outcome(seeRooms())).toBe(cached ? "allowed" : "module-off");

    await accessCache.invalidation.invalidate({ kind: "feature-flags" });
    await expect(seeRooms()).rejects.toMatchObject({ decision: { reason: "module-off" } });
  });

  it("of one account are cleared with that account", async () => {
    const { id, headers } = await signedInStaff("front_desk", "cache-desk-2@example.et");
    const seeRooms = () => guard.authorize(headers, "inn.room.view");
    await expect(seeRooms()).rejects.toMatchObject({ decision: { reason: "module-off" } });

    await db.featureFlagTarget.create({
      data: {
        id: crypto.randomUUID(),
        flagKey: "inn",
        targetType: "user",
        subjectId: id,
        value: true,
      },
    });
    expect(await outcome(seeRooms())).toBe(cached ? "module-off" : "allowed");

    await accessCache.invalidation.invalidate({ kind: "account", id });
    await expect(seeRooms()).resolves.toBeTruthy();
  });
});

describe("the session", () => {
  it("is never cached: a deactivated account is refused on its next request", async () => {
    const admin = await signedInStaff("admin", "cache-admin@example.et");
    const waiter = await signedInStaff("waiter", "cache-waiter@example.et");
    await expect(guard.requirePrincipal(waiter.headers)).resolves.toMatchObject({ id: waiter.id });

    const response = await post(`/api/v1/staff/${waiter.id}/deactivate`, {}, admin.cookie);
    expect(response.status).toBe(200);
    await expect(guard.identify(waiter.headers)).resolves.toBeNull();
  });
});

describe("invalidate", () => {
  it("never rejects, even when Redis fails", async () => {
    const failing = createDisabledRedis({ keyPrefix: "flamingo-test", environment: "test" });
    const broken = new Error("Redis is down");
    const cache = createAccessCache(() => ({
      ...failing,
      cache: {
        ...failing.cache,
        del: () => Promise.reject(broken),
        delByTag: () => Promise.reject(broken),
      },
    }));
    const error = console.error;
    console.error = () => {};
    try {
      await expect(
        cache.invalidation.invalidate(
          { kind: "role", key: "cashier" },
          { kind: "account", id: "someone" },
          { kind: "feature-flags" },
        ),
      ).resolves.toBeUndefined();
    } finally {
      console.error = error;
    }
  });
});
