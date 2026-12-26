import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Node, not jsdom: payment providers run on the server only.
    environment: "node",
    exclude: ["**/node_modules/**", "**/dist/**"],
  },
});
