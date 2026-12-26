import { randomUUID } from "node:crypto";
import { testDatabaseUrl } from "@waldo/testing/db";
import { vi } from "vitest";
import { pageRequest } from "./page-request";

// The settings `@/env` checks when a test first imports server code. Set here,
// not read from `.env`, so the tests never reach the development database.
Object.assign(process.env, {
  DATABASE_URL: testDatabaseUrl(),
  DATABASE_POOL_MAX: "2",
  BETTER_AUTH_SECRET: "test-secret-that-is-at-least-32-characters-long",
  BETTER_AUTH_URL: "http://localhost:3000",
  REALTIME_DRIVER: "memory",
  FEATURE_FLAGS: "",
  CRON_SECRET: "test-cron-secret-that-is-at-least-32-characters",
  // Redis is off unless TEST_REDIS_URL names one (use a database of its own,
  // such as redis://localhost:6379/1). Each test file gets a key prefix of
  // its own, since its database starts afresh and must not meet another
  // file's cached rows.
  REDIS_ENABLED: process.env.TEST_REDIS_URL ? "true" : "false",
  REDIS_URL: process.env.TEST_REDIS_URL ?? "",
  REDIS_KEY_PREFIX: `flamingo-test-${randomUUID().slice(0, 8)}`,
});

// Next runs `after` callbacks once a response is sent; there is no Next
// request here, so run them at once. Tests await their effects.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => unknown) => void task(),
  connection: async () => {},
}));

// Menu writes mark the public menu's cache stale, which needs a Next
// request; tests check the call instead.
vi.mock("next/cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/cache")>()),
  revalidateTag: vi.fn(),
}));

// Pages read the request through `next/headers`; `visitAs` sets it.
vi.mock("next/headers", () => ({ headers: async () => pageRequest.headers }));
