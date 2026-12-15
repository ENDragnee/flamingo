import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [{ find: /^@waldo\/ui\/(.*)/, replacement: path.resolve(__dirname, "./src/$1") }],
  },
  test: {
    environment: "jsdom",
    setupFiles: ["@waldo/testing/setup"],
    exclude: ["**/node_modules/**", "**/dist/**"],
  },
});
