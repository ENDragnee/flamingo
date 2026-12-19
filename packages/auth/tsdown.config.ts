import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["./src/server.ts", "./src/client.ts", "./src/access.ts"],
  format: "esm",
  dts: true,
  clean: true,
  deps: { neverBundle: [/^@waldo\//, /^better-auth/, /^@better-auth\//] },
});
