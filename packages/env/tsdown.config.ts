import { defineConfig } from "tsdown";

export default defineConfig({
  entry: {
    index: "./src/index.ts",
    client: "./src/client.ts",
    server: "./src/server.ts",
  },
  format: "esm",
  dts: true,
  clean: true,
  deps: { neverBundle: ["@t3-oss/env-core", "dotenv", "dotenv-expand", "zod"] },
});
