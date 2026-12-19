import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["./src/index.ts", "./src/server.ts", "./src/web.ts"],
  format: "esm",
  dts: true,
  clean: true,
  deps: { neverBundle: [/^@openfeature\//] },
});
