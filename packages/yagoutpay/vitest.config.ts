import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Node, not jsdom: the YagoutPay client and adapter run on the server only.
    // Every test fakes YagoutPay at the HTTP layer with msw; none reaches the network.
    environment: "node",
    exclude: ["**/node_modules/**", "**/dist/**"],
  },
});
