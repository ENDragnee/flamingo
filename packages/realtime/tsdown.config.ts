import { defineConfig } from "tsdown";

export default defineConfig({
  entry: [
    "./src/index.ts",
    "./src/ably-server.ts",
    "./src/ably-browser.ts",
    "./src/sse-server.ts",
    "./src/sse-browser.ts",
  ],
  format: "esm",
  dts: true,
  clean: true,
  deps: { neverBundle: [/^ably($|\/)/] },
});
