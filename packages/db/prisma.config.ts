import path from "node:path";
import { fileURLToPath } from "node:url";
import { findRepoRoot, loadHierarchicalEnv } from "@waldo/env";
import { defineConfig } from "prisma/config";

// Prisma 7 no longer loads .env files itself. Read the same layered files the
// app reads (repo root, then this package), with real environment variables
// winning, so `pnpm db:migrate` and `next dev` see the same DATABASE_URL.
const here = path.dirname(fileURLToPath(import.meta.url));
const files = loadHierarchicalEnv({
  dirs: [findRepoRoot(here), here],
  mode: process.env.NODE_ENV ?? "development",
});

export default defineConfig({
  schema: "prisma/schema",
  migrations: { path: "prisma/migrations" },
  // Left undefined when unset, so `prisma generate` works without a database
  // (CI builds). Migration commands stop with Prisma's own message instead.
  datasource: { url: process.env.DATABASE_URL ?? files.DATABASE_URL },
});
