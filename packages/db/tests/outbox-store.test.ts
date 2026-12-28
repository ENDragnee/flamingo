import { err, newId, ok } from "@waldo/shared";
import { testDatabaseUrl } from "@waldo/testing/db";
import { afterAll, describe, expect, it } from "vitest";
import { createDb, createOutboxStore, currentTx, withTx } from "../src";

/** The realtime outbox table and `withTx`'s commit hooks it relies on. */
const db = createDb({ url: testDatabaseUrl(), poolMax: 4 });
afterAll(() => db.$disconnect());

interface Signal {
  topic: string;
  event: { type: string; id: string };
}
const store = createOutboxStore<Signal>(db);
const T0 = new Date("2026-12-26T18:00:00Z");
const at = (ms: number) => new Date(T0.getTime() + ms);
const signal = (id: string): Signal => ({ topic: "floor", event: { type: "bill.changed", id } });
const row = (id: string) => db.outboxMessage.findUnique({ where: { id } });

describe("withTx commit hooks", () => {
  it("runs beforeCommit inside the transaction and afterCommit once it has committed", async () => {
    const steps: string[] = [];
    const value = await withTx(db, async () => {
      const scope = currentTx()!;
      scope.beforeCommit(async (tx) => {
        steps.push(`before:${await tx.outboxMessage.count({ where: { id: newId() } })}`);
      });
      scope.afterCommit(() => void steps.push("after"));
      steps.push("body");
      return ok(1);
    });
    expect(value).toEqual(ok(1));
    expect(steps).toEqual(["body", "before:0", "after"]);
    expect(currentTx()).toBeUndefined();
  });

  it("drops both hooks when the callback throws or refuses", async () => {
    const steps: string[] = [];
    const hooks = () => {
      currentTx()!.beforeCommit(async () => void steps.push("before"));
      currentTx()!.afterCommit(() => void steps.push("after"));
    };
    await expect(
      withTx(db, async () => {
        hooks();
        throw new Error("rolled back");
      }),
    ).rejects.toThrow("rolled back");
    expect(
      await withTx(db, async () => {
        hooks();
        return err("refused");
      }),
    ).toEqual(err("refused"));
    expect(steps).toEqual([]);
  });

  it("rolls the write back when a beforeCommit hook fails", async () => {
    const id = newId();
    await expect(
      withTx(db, async (tx) => {
        await store.write(tx, { id, signals: [signal("b1")], createdAt: T0 });
        currentTx()!.beforeCommit(async () => {
          throw new Error("outbox full");
        });
        return ok(id);
      }),
    ).rejects.toThrow("outbox full");
    expect(await row(id)).toBeNull();
  });
});

describe("createOutboxStore", () => {
  it("writes a message, and marks it sent once", async () => {
    const id = newId();
    await withTx(db, (tx) => store.write(tx, { id, signals: [signal("b1")], createdAt: T0 }));
    expect(await row(id)).toMatchObject({ signals: [signal("b1")], sentAt: null, attempts: 0 });

    await store.markSent([id], at(10));
    await store.markSent([id], at(20));
    expect((await row(id))!.sentAt).toEqual(at(10));
  });

  it("claims unsent messages past the grace period, oldest first, once per period", async () => {
    // Far in the past, so other tests' rows are never older.
    const base = new Date("2001-01-01T00:00:00Z").getTime();
    const old = newId();
    const older = newId();
    const fresh = newId();
    const sent = newId();
    await store.write(db, { id: old, signals: [signal("old")], createdAt: new Date(base + 2_000) });
    await store.write(db, { id: older, signals: [signal("older")], createdAt: new Date(base) });
    await store.write(db, {
      id: fresh,
      signals: [signal("fresh")],
      createdAt: new Date(base + 60_000),
    });
    await store.write(db, { id: sent, signals: [signal("sent")], createdAt: new Date(base) });
    await store.markSent([sent], new Date(base + 1));

    const before = new Date(base + 30_000);
    const now = new Date(base + 60_000);
    const claimed = await store.claimUnsent({ before, now, limit: 50 });
    const mine = claimed.filter(({ id }) => [old, older, fresh, sent].includes(id));
    expect(mine.map(({ id }) => id)).toEqual([older, old]);
    expect(mine[0]!.signals).toEqual([signal("older")]);
    expect(await row(older)).toMatchObject({ attempts: 1, lastAttemptAt: now });

    // Tried at `now`: not again until a later run's grace has passed.
    expect(await store.claimUnsent({ before, now, limit: 50 })).toEqual([]);
    const later = await store.claimUnsent({
      before: new Date(now.getTime() + 1),
      now: new Date(now.getTime() + 30_001),
      limit: 50,
    });
    expect(later.map(({ id }) => id)).toEqual(expect.arrayContaining([older, old, fresh]));
    await store.markSent([older, old, fresh], now);
  });

  it("gives two claims at once different messages", async () => {
    const base = new Date("2002-01-01T00:00:00Z").getTime();
    const ids = Array.from({ length: 6 }, () => newId());
    for (const [n, id] of ids.entries()) {
      await store.write(db, { id, signals: [signal(id)], createdAt: new Date(base + n) });
    }
    const claim = () =>
      store.claimUnsent({ before: new Date(base + 10), now: new Date(base + 20), limit: 3 });
    const [a, b] = await Promise.all([claim(), claim()]);
    const taken = [...a, ...b].map(({ id }) => id);
    expect(new Set(taken).size).toBe(taken.length);
    await store.markSent(ids, new Date(base + 30));
  });

  it("deletes sent messages, and unsent ones past their time", async () => {
    const base = new Date("2003-01-01T00:00:00Z").getTime();
    const sentOld = newId();
    const sentNew = newId();
    const unsentOld = newId();
    const unsentNew = newId();
    for (const id of [sentOld, sentNew, unsentOld]) {
      await store.write(db, { id, signals: [signal(id)], createdAt: new Date(base) });
    }
    await store.write(db, { id: unsentNew, signals: [], createdAt: new Date(base + 5_000) });
    await store.markSent([sentOld], new Date(base + 1_000));
    await store.markSent([sentNew], new Date(base + 9_000));

    expect(await store.deleteSent(new Date(base + 5_000))).toBeGreaterThanOrEqual(1);
    expect(await store.deleteUnsent(new Date(base + 1_000))).toBeGreaterThanOrEqual(1);
    expect(await row(sentOld)).toBeNull();
    expect(await row(unsentOld)).toBeNull();
    expect(await row(sentNew)).not.toBeNull();
    expect(await row(unsentNew)).not.toBeNull();
  });
});
