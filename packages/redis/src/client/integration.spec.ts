import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRedis } from "./create-redis";
import type { Redis } from "./types";

/**
 * The specs that need a real server.
 *
 * Everything else in this package runs against an in-memory fake, which can
 * prove the arithmetic but not the two things that actually matter here: that
 * the Lua scripts are atomic, and that the driver behaves as the ports assume.
 *
 * Skipped unless `REDIS_TEST_URL` is set, so `pnpm test` stays hermetic:
 *
 *   docker compose up -d redis
 *   REDIS_TEST_URL=redis://localhost:6379 pnpm --filter @waldo/redis test
 */
const url = process.env.REDIS_TEST_URL;

describe.skipIf(!url)("against a real Redis", () => {
  let redis: Redis;

  beforeAll(() => {
    redis = createRedis({
      url: url!,
      keyPrefix: "waldo",
      // A namespace of its own, so a failed run cannot leave keys behind that
      // a developer's own instance would then serve.
      environment: `test-${process.pid}`,
      commandTimeoutMs: 2_000,
    });
  });

  afterAll(async () => {
    await redis?.quit();
  });

  it("round-trips a cached value and honours the TTL", async () => {
    const key = redis.keys.key("cache", "integration", "value");

    await redis.cache.set(key, { hello: "world" }, { ttlMs: 60_000 });
    await expect(redis.cache.get(key)).resolves.toEqual({ hello: "world" });

    await redis.cache.del(key);
    await expect(redis.cache.get(key)).resolves.toBeUndefined();
  });

  it("counts one window atomically under concurrency", async () => {
    const key = redis.keys.key("ratelimit", "integration", `${Date.now()}`);
    const options = { windowMs: 5_000, limit: 5 };

    // Twenty concurrent hits: `INCR` + `PEXPIRE` from the client would let two
    // callers both see `hits == 1` and both reset the window.
    const verdicts = await Promise.all(
      Array.from({ length: 20 }, () => redis.rateLimit.hit(key, options)),
    );

    expect(verdicts.filter((v) => v.allowed)).toHaveLength(5);
    expect(verdicts.every((v) => !v.degraded)).toBe(true);
    expect(new Set(verdicts.map((v) => v.count)).size).toBe(20);

    await redis.rateLimit.reset(key);
  });

  it("hands the lock to exactly one of many contenders", async () => {
    const key = redis.keys.key("lock", "integration", `${Date.now()}`);

    const held = await Promise.all(
      Array.from({ length: 10 }, () => redis.lock.acquire(key, { ttlMs: 5_000 })),
    );

    const winners = held.filter((lock) => lock !== null);
    expect(winners).toHaveLength(1);

    await winners[0]?.release();
    await expect(redis.lock.acquire(key, { ttlMs: 1_000 })).resolves.not.toBeNull();
  });

  it("does not release a lease that has moved on", async () => {
    const key = redis.keys.key("lock", "integration", `expiry-${Date.now()}`);

    const first = await redis.lock.acquire(key, { ttlMs: 100 });
    await new Promise((resolve) => setTimeout(resolve, 150));
    const second = await redis.lock.acquire(key, { ttlMs: 5_000 });

    // Compare-and-delete: `first` must not remove the lease `second` now holds.
    await first?.release();
    await expect(redis.lock.acquire(key, { ttlMs: 1_000 })).resolves.toBeNull();
    await second?.release();
  });

  it("delivers a published message to a subscriber", async () => {
    const channel = redis.keys.channel("integration", "fanout");
    const received: string[] = [];

    const unsubscribe = await redis
      .subscriber()
      .subscribe<string>(channel, (message) => received.push(message));

    await redis.publisher.publish(channel, "hello");
    // Pub/sub is asynchronous; there is nothing to await on the delivery.
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(received).toEqual(["hello"]);
    await unsubscribe();
  });

  it("reports a live server, with the eviction policy it is running", async () => {
    const health = await redis.health();

    expect(health.status).toBe("up");
    expect(health.latencyMs).toBeGreaterThanOrEqual(0);
    expect(health.maxmemoryPolicy).toBeDefined();
  });

  it("lets one of many concurrent requests claim an idempotency key, and replays its answer", async () => {
    const key = `integration-${Date.now()}`;
    const now = new Date();
    const claim = (fingerprint = "f1", at = now) =>
      redis.idempotency.claim({
        callerId: "u1",
        key,
        fingerprint,
        now: at,
        expiresAt: new Date(at.getTime() + 60_000),
        staleBefore: new Date(at.getTime() - 5_000),
      });

    const claims = await Promise.all(Array.from({ length: 20 }, () => claim()));
    expect(claims.filter(({ kind }) => kind === "claimed")).toHaveLength(1);
    expect(claims.filter(({ kind }) => kind === "in_progress")).toHaveLength(19);

    // Through the real cjson: a slash, non-ASCII text and a null content type.
    const answer = { status: 201, body: '{"url":"/a/b","name":"ቡና"}', contentType: null };
    await expect(redis.idempotency.complete({ callerId: "u1", key, answer, now })).resolves.toBe(
      true,
    );
    await expect(redis.idempotency.release({ callerId: "u1", key })).resolves.toBe(false);
    await expect(claim()).resolves.toEqual({ kind: "replay", answer });
    await expect(claim("f2")).resolves.toEqual({ kind: "mismatch" });
    // Past its expiry on the caller's clock, the key is taken over.
    await expect(claim("f2", new Date(now.getTime() + 60_000))).resolves.toEqual({
      kind: "claimed",
    });
  });
});
