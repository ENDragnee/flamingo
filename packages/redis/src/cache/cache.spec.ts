import { beforeEach, describe, expect, it, vi } from "vitest";
import { createGuard } from "../client/guard";
import type { CommandClient } from "../client/types";
import { jsonCodec } from "../codec/codec";
import { createKeyBuilder } from "../keys/keys";
import { createInMemoryClient } from "../testing/in-memory-client";
import { createCache } from "./create-cache";
import type { Cache } from "./types";

const keys = createKeyBuilder({ prefix: "cdr", environment: "test" });

function build(client: CommandClient, now: () => number = () => 0): Cache {
  return createCache({
    guard: createGuard(
      { commandTimeoutMs: 50, failureThreshold: 5, cooldownMs: 100 },
      { client, telemetry: { record: () => {} }, now },
    ),
    keys,
  });
}

describe("createCache", () => {
  let clock = 0;
  const now = () => clock;

  beforeEach(() => {
    clock = 0;
  });

  it("stores and reads a value", async () => {
    const cache = build(createInMemoryClient(now), now);
    const key = keys.key("cache", "user", "u1");

    await cache.set(key, { name: "ada" }, { ttlMs: 1_000 });
    await expect(cache.get<{ name: string }>(key)).resolves.toEqual({
      name: "ada",
    });
  });

  it("misses once the TTL has passed", async () => {
    const cache = build(createInMemoryClient(now), now);
    const key = keys.key("cache", "user", "u1");

    await cache.set(key, "ada", { ttlMs: 1_000 });
    clock += 1_001;

    await expect(cache.get(key)).resolves.toBeUndefined();
  });

  it("treats an entry written under an older schema version as a miss", async () => {
    const client = createInMemoryClient(now);
    const cache = build(client, now);
    const key = keys.key("cache", "user", "u1");

    await cache.set(key, "ada", {
      ttlMs: 1_000,
      codec: jsonCodec({ version: 1 }),
    });

    await expect(cache.get(key, jsonCodec<string>({ version: 2 }))).resolves.toBeUndefined();
  });

  it("runs one load for concurrent misses on the same key", async () => {
    const cache = build(createInMemoryClient(now), now);
    const key = keys.key("cache", "report", "r1");
    const load = vi.fn(async () => "computed");

    const results = await Promise.all([
      cache.getOrSet(key, { ttlMs: 1_000 }, load),
      cache.getOrSet(key, { ttlMs: 1_000 }, load),
      cache.getOrSet(key, { ttlMs: 1_000 }, load),
    ]);

    expect(results).toEqual(["computed", "computed", "computed"]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("serves the loaded value even when Redis is unreachable", async () => {
    const dead: CommandClient = {
      ...createInMemoryClient(now),
      get: async () => {
        throw new Error("ECONNREFUSED");
      },
      setWithTtl: async () => {
        throw new Error("ECONNREFUSED");
      },
    };
    const cache = build(dead, now);
    const key = keys.key("cache", "report", "r1");

    // Fail open: a cache outage is a latency event, not an availability one.
    await expect(cache.getOrSet(key, { ttlMs: 1_000 }, async () => "computed")).resolves.toBe(
      "computed",
    );
  });

  it("invalidates a whole tag without scanning the keyspace", async () => {
    const client = createInMemoryClient(now);
    const cache = build(client, now);
    const first = keys.key("cache", "member", "m1");
    const second = keys.key("cache", "member", "m2");

    await cache.set(first, "a", { ttlMs: 1_000, tags: ["org_1"] });
    await cache.set(second, "b", { ttlMs: 1_000, tags: ["org_1"] });
    await cache.delByTag("org_1");

    await expect(cache.get(first)).resolves.toBeUndefined();
    await expect(cache.get(second)).resolves.toBeUndefined();
    expect(client.sets.get(keys.tagSet("org_1"))).toBeUndefined();
  });

  it("deletes nothing when given no keys", async () => {
    const client = createInMemoryClient(now);
    const unlink = vi.spyOn(client, "unlink");
    const cache = build(client, now);

    await cache.del();
    expect(unlink).not.toHaveBeenCalled();
  });
});
