import { defineConfig } from "tsdown";

export default defineConfig({
  entry: { "settings/index": "./src/settings/index.ts" },
  format: "esm",
  dts: true,
  clean: true,
  deps: { neverBundle: [/^@waldo\//] },
});
