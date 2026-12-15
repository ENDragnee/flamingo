import { defineConfig } from "tsdown";

// The generated Prisma client (src/generated/prisma, from `prisma generate`)
// is bundled into dist; its runtime, the pg adapter and pg stay external.
export default defineConfig({
  entry: ["./src/index.ts"],
  format: "esm",
  dts: true,
  clean: true,
  deps: { neverBundle: [/^@prisma\//, "pg", "@waldo/shared"] },
});
