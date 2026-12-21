import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

/**
 * Component and unit tests for the app (ARCH-008): jsdom, the shared MSW
 * server from `@waldo/testing`, and the app's `@/` alias. Playwright covers
 * the running app in `tests/`.
 */
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [{ find: /^@\/(.*)/, replacement: path.resolve(import.meta.dirname, "src/$1") }],
  },
  test: {
    environment: "jsdom",
    setupFiles: ["@waldo/testing/setup"],
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
