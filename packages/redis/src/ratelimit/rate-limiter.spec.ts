import { beforeEach, describe, expect, it } from "vitest";
import { createGuard } from "../client/guard";
import type { CommandClient } from "../client/types";
import { createKeyBuilder } from "../keys/keys";
import { createInMemoryClient } from "../testing/in-memory-client";
import { createLocalWindow } from "./local-window";
import { createRateLimiter } from "./create-rate-limiter";
import type { RateLimiter } from "./types";

const keys = createKeyBuilder({ prefix: "cdr", environment: "test" });

describe("createRateLimiter", () => {
  let clock = 0;
  const now = () => clock;

  function build(client: CommandClient): RateLimiter {
    return createRateLimiter({
      guard: createGuard(
        { commandTimeoutMs: 50, failureThreshold: 5, cooldownMs: 100 },
        { client, telemetry: { record: () => {} }, now },
      ),
      keys,
      fallback: createLocalWindow({}, now),
    });
  }

  beforeEach(() => {
    clock = 0;
  });

  it("allows up to the limit and refuses past it", async () => {
    const limiter = build(createInMemoryClient(now));
    const key = keys.key("ratelimit", "ip", "1.2.3.4");
    const options = { windowMs: 1_000, limit: 2 };

    expect(await limiter.hit(key, options)).toMatchObject({
      allowed: true,
      count: 1,
      remaining: 1,
      degraded: false,
    });
    expect(await limiter.hit(key, options)).toMatchObject({ allowed: true });
    expect(await limiter.hit(key, options)).toMatchObject({
      allowed: false,
      blocked: true,
      remaining: 0,
    });
  });

  it("starts a fresh window once the old one expires", async () => {
    const limiter = build(createInMemoryClient(now));
    const key = keys.key("ratelimit", "ip", "1.2.3.4");
    const options = { windowMs: 1_000, limit: 1 };

    await limiter.hit(key, options);
    expect(await limiter.hit(key, options)).toMatchObject({ allowed: false });

    clock += 1_001;
    expect(await limiter.hit(key, options)).toMatchObject({
      allowed: true,
      count: 1,
    });
  });

  it("keeps refusing for the block duration, past the window", async () => {
    const limiter = build(createInMemoryClient(now));
    const key = keys.key("ratelimit", "auth", "signin");
    const options = { windowMs: 1_000, limit: 1, blockMs: 10_000 };

    await limiter.hit(key, options);
    expect(await limiter.hit(key, options)).toMatchObject({
      blocked: true,
      resetAfterMs: 10_000,
    });

    clock += 2_000;
    // The window rolled over; the block has not.
    expect(await limiter.hit(key, options)).toMatchObject({
      allowed: false,
      blocked: true,
    });

    clock += 9_000;
    expect(await limiter.hit(key, options)).toMatchObject({ allowed: true });
  });

  it("degrades to a per-replica budget instead of letting everything through", async () => {
    const dead: CommandClient = {
      ...createInMemoryClient(now),
      eval: async () => {
        throw new Error("ECONNREFUSED");
      },
    };
    const limiter = build(dead);
    const key = keys.key("ratelimit", "ip", "1.2.3.4");
    const options = { windowMs: 1_000, limit: 2 };

    const first = await limiter.hit(key, options);
    expect(first).toMatchObject({ allowed: true, degraded: true });

    await limiter.hit(key, options);
    // Still enforcing, still marked: fail-open here would re-open the top
    // security risk during exactly the incident an attacker would pick.
    expect(await limiter.hit(key, options)).toMatchObject({
      allowed: false,
      degraded: true,
    });
  });

  it("clears a counter on reset", async () => {
    const limiter = build(createInMemoryClient(now));
    const key = keys.key("ratelimit", "ip", "1.2.3.4");
    const options = { windowMs: 1_000, limit: 1 };

    await limiter.hit(key, options);
    await limiter.reset(key);

    expect(await limiter.hit(key, options)).toMatchObject({
      allowed: true,
      count: 1,
    });
  });
});

describe("createLocalWindow", () => {
  it("stays bounded during a long outage", () => {
    const window = createLocalWindow({ maxEntries: 10 }, () => 0);

    for (let i = 0; i < 100; i++) {
      window.hit(`subject-${i}`, { windowMs: 1_000, limit: 1 });
    }

    expect(window.size()).toBeLessThanOrEqual(11);
  });
});
