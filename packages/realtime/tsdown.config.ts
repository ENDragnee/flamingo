import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["./src/index.ts", "./src/ably-server.ts", "./src/ably-browser.ts"],
  format: "esm",
  dts: true,
  clean: true,
  deps: { neverBundle: [/^ably($|\/)/] },
});
