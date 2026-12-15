import { newId } from "@waldo/shared";
import { testDatabaseUrl } from "@waldo/testing/db";
import { afterAll, describe, expect, it } from "vitest";
import { conditionalUpdate, createDb, RECORD_CHANGED, versionedUpdate, withTx } from "../src";

const db = createDb({ url: testDatabaseUrl(), poolMax: 4 });
afterAll(() => db.$disconnect());

function addStaff(name = "Abebe") {
  const id = newId();
  return db.user.create({ data: { id, name, email: `${id}@example.et`, role: "waiter" } });
}

describe("test database", () => {
  it("starts empty and fully migrated", async () => {
    expect(await db.user.count()).toBe(0);
    const triggers = await db.$queryRaw<{ tgname: string }[]>`
      SELECT tgname FROM pg_trigger WHERE tgname = 'audit_entry_append_only'`;
    expect(triggers).toHaveLength(1);
  });
});

describe("conditionalUpdate", () => {
  it("lets exactly one of two concurrent writes win", async () => {
    const staff = await addStaff();
    const deactivate = () =>
      withTx(db, (tx) =>
        conditionalUpdate(tx.user, {
          where: { id: staff.id, banned: false },
          data: { banned: true },
        }),
      );

    const results = await Promise.all([deactivate(), deactivate()]);

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toEqual({ ok: false, error: RECORD_CHANGED });
    expect(RECORD_CHANGED.message).toBe("This record was already handled");
  });

  it("returns the updated row", async () => {
    const staff = await addStaff();
    const result = await conditionalUpdate(db.user, {
      where: { id: staff.id, banned: false },
      data: { banned: true },
    });
    expect(result.ok && result.value.banned).toBe(true);
  });
});

describe("versionedUpdate", () => {
  it("refuses an edit made from a stale version and bumps the version", async () => {
    const staff = await addStaff();
    const first = await versionedUpdate(db.user, {
      id: staff.id,
      version: staff.version,
      data: { name: "Abebe Kebede" },
    });
    const second = await versionedUpdate(db.user, {
      id: staff.id,
      version: staff.version,
      data: { name: "Someone else" },
    });

    expect(first.ok && first.value.version).toBe(staff.version + 1);
    expect(second).toEqual({ ok: false, error: RECORD_CHANGED });
    expect((await db.user.findUniqueOrThrow({ where: { id: staff.id } })).name).toBe(
      "Abebe Kebede",
    );
  });
});

describe("withTx", () => {
  it("rolls back every write when the callback throws", async () => {
    const id = newId();
    await expect(
      withTx(db, async (tx) => {
        await tx.user.create({
          data: { id, name: "x", email: `${id}@example.et`, role: "cashier" },
        });
        expect(await tx.user.count({ where: { id } })).toBe(1);
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await db.user.count({ where: { id } })).toBe(0);
  });
});
