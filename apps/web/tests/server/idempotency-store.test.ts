import { createMemoryIdempotencyStore, type IdempotencyStore } from "@waldo/api";
import { createIdempotencyStore } from "@waldo/db";
import type { IdempotencyKeys } from "@waldo/redis";
import { newId } from "@waldo/shared";
import { afterAll, describe, expect, it } from "vitest";
import { env } from "@/env";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { createIdempotency, idempotency } from "@/server/idempotency";

/**
 * Every store `idempotent()` may be given (EPIC-03/D9) keeps the same rules:
 * the in-memory one, the `IdempotencyKey` table, and the app's store, which
 * is Redis when `TEST_REDIS_URL` is set and the table when it is not.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const postgres = createIdempotencyStore(db);
const T0 = new Date("2026-12-26T18:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const at = (ms: number) => new Date(T0.getTime() + ms);
const answer = { status: 201, body: '{"data":{"id":"r1"}}', contentType: "application/json" };

function claimer(store: IdempotencyStore) {
  return (key: string, ms = 0, fingerprint = "f1", callerId = "u1") =>
    store.claim({
      callerId,
      key,
      fingerprint,
      now: at(ms),
      expiresAt: at(ms + DAY),
      staleBefore: at(ms - 60_000),
    });
}

const stores: [string, IdempotencyStore][] = [
  ["memory", createMemoryIdempotencyStore()],
  ["Postgres", postgres],
  [env.REDIS_ENABLED ? "the app's (Redis)" : "the app's (Redis off)", idempotency],
];

describe.each(stores)("the %s store", (_name, store) => {
  const claimAt = claimer(store);

  it("lets one of three requests arriving together hold a key", async () => {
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
    expect(await claimAt(expired, DAY + 10, "another request")).toEqual({ kind: "in_progress" });
  });

  it("never lets release drop a completed answer", async () => {
    const key = newId();
    await claimAt(key);
    await store.complete({ callerId: "u1", key, answer, now: at(100) });
    await store.release({ callerId: "u1", key });
    expect(await claimAt(key, 200)).toEqual({ kind: "replay", answer });
  });
});

describe("the app's store", () => {
  const row = (key: string) =>
    db.idempotencyKey.findUnique({ where: { callerId_key: { callerId: "u1", key } } });

  it("keeps answers in Redis when it is on, and in the table when it is off", async () => {
    const key = newId();
    await claimer(idempotency)(key);
    await idempotency.complete({ callerId: "u1", key, answer, now: at(100) });
    expect(Boolean(await row(key))).toBe(!env.REDIS_ENABLED);
  });

  it("claims and answers in the table a request that Redis cannot take", async () => {
    const down: IdempotencyKeys = {
      claim: async () => ({ kind: "unavailable" }),
      complete: async () => false,
      release: async () => false,
    };
    const store = createIdempotency(() => down, postgres);
    const claimAt = claimer(store);

    const key = newId();
    expect(await claimAt(key)).toEqual({ kind: "claimed" });
    await store.complete({ callerId: "u1", key, answer, now: at(100) });
    expect(await row(key)).toMatchObject({ status: 201, body: answer.body });
    expect(await claimAt(key, 1000)).toEqual({ kind: "replay", answer });

    const released = newId();
    await claimAt(released);
    await store.release({ callerId: "u1", key: released });
    expect(await row(released)).toBeNull();
  });
});
