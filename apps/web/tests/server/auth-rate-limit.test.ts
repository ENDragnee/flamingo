import { randomUUID } from "node:crypto";
import { createDisabledRedis } from "@waldo/redis";
import { describe, expect, it } from "vitest";
import { authRateLimitStore } from "@/server/auth-rate-limit";
import { redis } from "@/server/redis";

/**
 * Better Auth's rate-limit store (`rateLimitStore`): on the in-process
 * client, and on the app's own client, which is Redis when the run sets
 * TEST_REDIS_URL.
 */
const clients = {
  "the in-process client": createDisabledRedis({ keyPrefix: "flamingo-test", environment: "test" }),
  "the app's client": redis(),
};

describe.each(Object.entries(clients))("the sign-in limit on %s", (_name, client) => {
  const store = authRateLimitStore(() => client);
  const rule = { window: 1, max: 2 };
  // Better Auth's key is the address and the path; one of its own per test.
  const key = () => `127.0.0.1|/sign-in/email|${randomUUID()}`;

  it("allows `max` requests in a window, then refuses with a retry time", async () => {
    const subject = key();
    expect(await store.consume(subject, rule)).toEqual({ allowed: true, retryAfter: null });
    expect(await store.consume(subject, rule)).toEqual({ allowed: true, retryAfter: null });
    expect(await store.consume(subject, rule)).toEqual({ allowed: false, retryAfter: 1 });
  });

  it("counts each key apart", async () => {
    const [first, second] = [key(), key()];
    await store.consume(first, rule);
    await store.consume(first, rule);
    expect((await store.consume(first, rule)).allowed).toBe(false);
    expect((await store.consume(second, rule)).allowed).toBe(true);
  });

  it("allows again once the window has expired", async () => {
    const subject = key();
    for (let i = 0; i < 3; i++) await store.consume(subject, rule);
    expect((await store.consume(subject, rule)).allowed).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    expect(await store.consume(subject, rule)).toEqual({ allowed: true, retryAfter: null });
  });
});
