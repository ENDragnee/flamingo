import { defineConfig } from "tsdown";

export default defineConfig({
  entry: {
    "settings/index": "./src/settings/index.ts",
    "staff/index": "./src/staff/index.ts",
    "venue/index": "./src/venue/index.ts",
  },
  format: "esm",
  dts: true,
  clean: true,
  deps: { neverBundle: [/^@waldo\//] },
});
