import { createAuditService } from "@waldo/audit";
import { newId } from "@waldo/shared";
import { testDatabaseUrl } from "@waldo/testing/db";
import { afterAll, describe, expect, it } from "vitest";
import { createAuditStore, createDb, createFeatureFlagStore, withTx, type Tx } from "../src";

const db = createDb({ url: testDatabaseUrl(), poolMax: 4 });
const audit = createAuditService<Tx>({
  ...createAuditStore(db),
  buffer: { batchSize: 50, flushIntervalMs: 60_000, maxBufferedEvents: 1000 },
});
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

describe("createAuditStore", () => {
  it("saves an entry with its change, and drops it when the change rolls back", async () => {
    const id = newId();
    await withTx(db, async (tx) => {
      await tx.user.create({
        data: { id, name: "Abebe", email: `${id}@example.et`, role: "waiter" },
      });
      await audit.inTransaction(tx, {
        action: "staff.created",
        target: { type: "staff", id },
        actor: { id, label: "Abebe" },
        after: { name: "Abebe", passwordHash: "x" },
      });
    });
    const entry = await db.auditEntry.findFirstOrThrow({ where: { entityId: id } });
    expect(entry).toMatchObject({
      action: "staff.created",
      actorId: id,
      category: "mutation",
      outcome: "success",
      before: null,
      after: { name: "Abebe", passwordHash: "[REDACTED]" },
    });

    const lost = newId();
    await expect(
      withTx(db, async (tx) => {
        await audit.inTransaction(tx, {
          action: "staff.created",
          target: { type: "staff", id: lost },
        });
        throw new Error("use case failed");
      }),
    ).rejects.toThrow("use case failed");
    expect(await db.auditEntry.count({ where: { entityId: lost } })).toBe(0);
  });

  it("writes buffered entries in one batch on flush", async () => {
    const marker = newId();
    for (const email of ["a@x.et", "b@x.et"]) {
      await audit.record({
        action: "auth.sign-in-failed",
        target: { type: "session", id: marker },
        actor: { label: email },
        category: "security",
        outcome: "denied",
        severity: "warning",
        delivery: "buffered",
        request: { ipAddress: "10.0.0.1", userAgent: "test" },
      });
    }
    expect(await db.auditEntry.count({ where: { entityId: marker } })).toBe(0);
    await audit.flush();
    const rows = await db.auditEntry.findMany({
      where: { entityId: marker },
      orderBy: { id: "asc" },
    });
    expect(rows.map((r) => [r.actorLabel, r.actorId, r.category, r.outcome, r.ipAddress])).toEqual([
      ["a@x.et", null, "security", "denied", "10.0.0.1"],
      ["b@x.et", null, "security", "denied", "10.0.0.1"],
    ]);
  });
});

describe("createFeatureFlagStore", () => {
  it("reads a flag with its targets, and null for a flag with no row", async () => {
    const store = createFeatureFlagStore(db);
    const key = `test.${newId().slice(-8)}`;
    await db.featureFlag.create({
      data: {
        key,
        enabled: true,
        defaultValue: false,
        targets: {
          create: [{ id: newId(), targetType: "role", subjectId: "bartender", value: true }],
        },
      },
    });
    expect(await store.find(key)).toEqual({
      key,
      enabled: true,
      defaultValue: false,
      startsAt: null,
      endsAt: null,
      targets: [{ targetType: "role", subjectId: "bartender", value: true }],
    });
    expect(await store.find("missing")).toBeNull();
  });

  it("refuses a window that ends before it starts", async () => {
    await expect(
      db.featureFlag.create({
        data: {
          key: `bad.${newId().slice(-8)}`,
          startsAt: new Date("2027-01-02"),
          endsAt: new Date("2027-01-01"),
        },
      }),
    ).rejects.toThrow(/FeatureFlag_window_check/);
  });
});
