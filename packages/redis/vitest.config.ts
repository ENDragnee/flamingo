import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Node, not jsdom: this package is backend-only and never runs in a
    // browser. Integration specs skip themselves unless REDIS_TEST_URL is set.
    environment: "node",
    globals: true,
    exclude: ["**/node_modules/**", "**/dist/**"],
  },
});
