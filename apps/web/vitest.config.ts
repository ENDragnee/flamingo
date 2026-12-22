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
 */
export default defineConfig({
  test: {
    projects: [
      {
        plugins: [react()],
        resolve: { alias },
        test: {
          name: "ui",
          environment: "jsdom",
          setupFiles: ["@waldo/testing/setup"],
          include: ["src/**/*.test.{ts,tsx}"],
        },
      },
      {
        resolve: { alias },
        test: {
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
