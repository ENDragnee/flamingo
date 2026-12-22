import { newId } from "@waldo/shared";
import { testDatabaseUrl } from "@waldo/testing/db";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createDb, seedFirstAdmin, type SeedFirstAdminOptions } from "../src";

const db = createDb({ url: testDatabaseUrl(), poolMax: 4 });
afterAll(() => db.$disconnect());
beforeEach(async () => {
  await db.user.deleteMany();
});

const seed = (overrides: Partial<SeedFirstAdminOptions> = {}) =>
  seedFirstAdmin(db, {
    name: "Owner",
    email: "Owner@Example.et",
    password: "temporary-pass",
    hashPassword: async (password) => `hashed:${password.length}`,
    generateId: newId,
    ...overrides,
  });

describe("seedFirstAdmin", () => {
  it("creates an admin who must change the password, storing only the hash", async () => {
    const result = await seed();
    const user = await db.user.findFirstOrThrow({ include: { accounts: true } });
    expect(result).toEqual({ status: "created", id: user.id });
    expect(user).toMatchObject({
      email: "owner@example.et",
      role: "admin",
      mustChangePassword: true,
      banned: false,
    });
    expect(user.accounts).toMatchObject([
      { providerId: "credential", accountId: user.id, password: "hashed:14" },
    ]);
  });

  it("does nothing on a second run, even with another email", async () => {
    await seed();
    expect(await seed({ email: "second@example.et" })).toEqual({ status: "exists" });
    expect(await db.user.count()).toBe(1);
  });

  it("creates one admin when runs overlap", async () => {
    const results = await Promise.all(
      ["a@example.et", "b@example.et", "c@example.et"].map((email) => seed({ email })),
    );
    expect(results.filter((result) => result.status === "created")).toHaveLength(1);
    expect(await db.user.count()).toBe(1);
  });

  it("refuses an email that belongs to another role, and leaves that account alone", async () => {
    await db.user.create({
      data: { id: newId(), name: "Waiter", email: "owner@example.et", role: "waiter" },
    });
    await expect(seed()).rejects.toThrow("not an admin");
    expect(await db.user.findMany()).toMatchObject([{ role: "waiter", name: "Waiter" }]);
  });

  it("saves nothing when hashing fails, so the next run can succeed", async () => {
    await expect(
      seed({ hashPassword: () => Promise.reject(new Error("no entropy")) }),
    ).rejects.toThrow("no entropy");
    expect(await db.user.count()).toBe(0);
    expect(await seed()).toMatchObject({ status: "created" });
  });
});
