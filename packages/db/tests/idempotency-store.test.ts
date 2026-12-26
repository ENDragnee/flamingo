import { newId } from "@waldo/shared";
import { testDatabaseUrl } from "@waldo/testing/db";
import { afterAll, describe, expect, it } from "vitest";
import { createDb, createIdempotencyStore } from "../src";

/** The `IdempotencyKey` table behind `idempotent()` (EPIC-03/D9, DEC-0036). */
const db = createDb({ url: testDatabaseUrl(), poolMax: 4 });
afterAll(() => db.$disconnect());

const store = createIdempotencyStore(db);
const T0 = new Date("2026-12-26T18:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const at = (ms: number) => new Date(T0.getTime() + ms);
const claimAt = (key: string, ms = 0, fingerprint = "f1", callerId = "u1") =>
  store.claim({
    callerId,
    key,
    fingerprint,
    now: at(ms),
    expiresAt: at(ms + DAY),
    staleBefore: at(ms - 60_000),
  });
const answer = { status: 201, body: '{"data":{"id":"r1"}}', contentType: "application/json" };

describe("createIdempotencyStore", () => {
  it("lets one of two requests arriving together hold a key", async () => {
    const key = newId();
    const claims = await Promise.all([claimAt(key), claimAt(key), claimAt(key)]);
    expect(claims.map(({ kind }) => kind).sort()).toEqual([
      "claimed",
      "in_progress",
      "in_progress",
    ]);
  });

  it("replays a completed answer, and refuses the key for another request", async () => {
    const key = newId();
    await claimAt(key);
    await store.complete({ callerId: "u1", key, answer, now: at(100) });

    expect(await claimAt(key, 1000)).toEqual({ kind: "replay", answer });
    expect(await claimAt(key, 1000, "f2")).toEqual({ kind: "mismatch" });
    expect(await claimAt(key, 1000, "f1", "u2")).toEqual({ kind: "claimed" });
  });

  it("frees a released key, and takes over an expired or abandoned one", async () => {
    const released = newId();
    await claimAt(released);
    await store.release({ callerId: "u1", key: released });
    expect(await claimAt(released, 10)).toEqual({ kind: "claimed" });

    const abandoned = newId();
    await claimAt(abandoned);
    expect(await claimAt(abandoned, 59_000)).toEqual({ kind: "in_progress" });
    expect(await claimAt(abandoned, 61_000)).toEqual({ kind: "claimed" });

    const expired = newId();
    await claimAt(expired);
    await store.complete({ callerId: "u1", key: expired, answer, now: at(100) });
    expect(await claimAt(expired, DAY, "another request")).toEqual({ kind: "claimed" });
    const row = await db.idempotencyKey.findUniqueOrThrow({
      where: { callerId_key: { callerId: "u1", key: expired } },
    });
    expect(row).toMatchObject({ fingerprint: "another request", status: null, completedAt: null });
  });

  it("never lets release drop a completed answer", async () => {
    const key = newId();
    await claimAt(key);
    await store.complete({ callerId: "u1", key, answer, now: at(100) });
    await store.release({ callerId: "u1", key });
    expect(await claimAt(key, 200)).toEqual({ kind: "replay", answer });
  });

  it("deletes expired rows only", async () => {
    const old = newId();
    const fresh = newId();
    await claimAt(old, -2 * DAY);
    await claimAt(fresh);
    expect(await store.deleteExpired(T0)).toBeGreaterThanOrEqual(1);
    const left = await db.idempotencyKey.findMany({ where: { key: { in: [old, fresh] } } });
    expect(left.map(({ key }) => key)).toEqual([fresh]);
  });
});
