import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Node, not jsdom: the Chapa client and adapter run on the server only.
    // Every test fakes Chapa at the HTTP layer with msw; none reaches the network.
    environment: "node",
    exclude: ["**/node_modules/**", "**/dist/**"],
  },
});
