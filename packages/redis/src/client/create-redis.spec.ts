import { describe, expect, it, vi } from "vitest";
import { createDisabledRedis } from "./disabled";
import { createRedis } from "./create-redis";
import { createInMemoryClient, createInMemorySubscriber } from "../testing/in-memory-client";

describe("createRedis", () => {
  it("opens no connection when the caller supplies a client", async () => {
    const client = createInMemoryClient();
    const redis = createRedis(
      { url: "redis://unreachable:6379", keyPrefix: "waldo", environment: "test" },
      { client },
    );

    const key = redis.keys.key("cache", "user", "u1");
    await redis.cache.set(key, "ada", { ttlMs: 1_000 });

    // A real connection to `unreachable` would have failed; the fake answered.
    await expect(redis.cache.get(key)).resolves.toBe("ada");
  });

  it("allocates the subscriber connection on first use, not before", () => {
    const subscriberFactory = vi.fn(() => createInMemorySubscriber());
    const redis = createRedis(
      { url: "redis://unreachable:6379", keyPrefix: "waldo", environment: "test" },
      { client: createInMemoryClient(), subscriberFactory },
    );

    expect(subscriberFactory).not.toHaveBeenCalled();

    const first = redis.subscriber();
    const second = redis.subscriber();

    // One connection in subscribe mode, reused: a connection per subscription
    // would multiply sockets by features.
    expect(subscriberFactory).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);
  });

  it("closes both connections on quit", async () => {
    const client = createInMemoryClient();
    const subscriber = createInMemorySubscriber();
    const close = vi.spyOn(subscriber, "close");
    const redis = createRedis(
      { url: "redis://unreachable:6379", keyPrefix: "waldo", environment: "test" },
      { client, subscriberFactory: () => subscriber },
    );

    redis.subscriber();
    await redis.quit();

    expect(close).toHaveBeenCalledTimes(1);
    expect(client.closed).toBe(true);
  });

  it("reports the key namespace and never the key to telemetry", async () => {
    const namespaces: string[] = [];
    const redis = createRedis(
      { url: "redis://unreachable:6379", keyPrefix: "waldo", environment: "test" },
      {
        client: createInMemoryClient(),
        telemetry: { record: (event) => namespaces.push(event.namespace) },
      },
    );

    await redis.cache.get(redis.keys.key("session", redis.keys.org("o1"), "t"));

    expect(namespaces).toEqual(["session"]);
  });
});

describe("createDisabledRedis", () => {
  it("behaves as the app did before Redis existed", async () => {
    const redis = createDisabledRedis({ keyPrefix: "waldo", environment: "test" });
    const key = redis.keys.key("cache", "user", "u1");

    await redis.cache.set(key, "ada", { ttlMs: 1_000 });
    await expect(redis.cache.get(key)).resolves.toBeUndefined();
    await expect(redis.cache.getOrSet(key, { ttlMs: 1_000 }, async () => "loaded")).resolves.toBe(
      "loaded",
    );
    await expect(
      redis.lock.acquire(redis.keys.key("lock", "job"), { ttlMs: 1_000 }),
    ).resolves.toBeNull();
  });

  it("still enforces a per-replica budget, marked degraded", async () => {
    const redis = createDisabledRedis({ keyPrefix: "waldo", environment: "test" });
    const key = redis.keys.key("ratelimit", "ip", "1.2.3.4");
    const options = { windowMs: 1_000, limit: 1 };

    expect(await redis.rateLimit.hit(key, options)).toMatchObject({
      allowed: true,
      degraded: true,
    });
    expect(await redis.rateLimit.hit(key, options)).toMatchObject({
      allowed: false,
      degraded: true,
    });
  });

  it("never reports itself healthy", async () => {
    await expect(
      createDisabledRedis({ keyPrefix: "waldo", environment: "test" }).health(),
    ).resolves.toMatchObject({
      status: "down",
    });
  });
});
