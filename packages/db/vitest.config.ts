import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    exclude: ["**/node_modules/**", "**/dist/**"],
    // Each worker gets its own database, cloned from a migrated template
    // before every test file (@waldo/testing/db).
    globalSetup: ["./tests/global-setup.ts"],
    setupFiles: ["@waldo/testing/db/setup"],
  },
});
