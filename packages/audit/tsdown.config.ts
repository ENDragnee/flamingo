import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["./src/index.ts", "./src/vocabulary.ts"],
  format: "esm",
  dts: true,
  clean: true,
});
