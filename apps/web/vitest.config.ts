import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const alias = [{ find: /^@\/(.*)/, replacement: path.resolve(import.meta.dirname, "src/$1") }];

/**
 * The app's tests (ARCH-008), in two projects. Playwright covers the running
 * app in the root `tests/`.
 *
 * - `ui`: components and view models, with jsdom and the shared MSW server.
 * - `server`: the mounted `/api` route with Flamingo's own settings, against
 *   a real Postgres (`postgres-test`), one database per worker.
 *
 * Both are heavy: a page in jsdom, or password hashing, per test. On a slow or
 * busy computer the default of one worker per core pushed good tests over the
 * 5 s limit, so there are fewer workers and more time. A test that hangs still
 * fails, only later.
 */
const patient = { testTimeout: 30_000, hookTimeout: 30_000, expect: { poll: { timeout: 10_000 } } };

export default defineConfig({
  test: {
    maxWorkers: 4,
    projects: [
      {
        plugins: [react()],
        resolve: { alias },
        test: {
          ...patient,
          name: "ui",
          environment: "jsdom",
          setupFiles: ["@waldo/testing/setup"],
          include: ["src/**/*.test.{ts,tsx}"],
        },
      },
      {
        resolve: { alias },
        test: {
          ...patient,
          name: "server",
          environment: "node",
          globalSetup: ["./tests/server/global-setup.ts"],
          setupFiles: ["@waldo/testing/db/setup", "./tests/server/setup.ts"],
          include: ["tests/server/**/*.test.ts"],
        },
      },
    ],
  },
});
