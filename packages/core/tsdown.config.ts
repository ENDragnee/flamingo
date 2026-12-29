import { defineConfig } from "tsdown";

export default defineConfig({
  entry: {
    "billing/index": "./src/billing/index.ts",
    "inn/index": "./src/inn/index.ts",
    "lounge/index": "./src/lounge/index.ts",
    "menu/index": "./src/menu/index.ts",
    "reporting/index": "./src/reporting/index.ts",
    "requests/index": "./src/requests/index.ts",
    index: "./src/core.ts",
    "service/index": "./src/service/index.ts",
    "settings/index": "./src/settings/index.ts",
    "staff/index": "./src/staff/index.ts",
    "stock/index": "./src/stock/index.ts",
    "venue/index": "./src/venue/index.ts",
  },
  format: "esm",
  dts: true,
  clean: true,
  deps: { neverBundle: [/^@waldo\//] },
});
