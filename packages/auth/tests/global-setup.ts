import path from "node:path";
import { fileURLToPath } from "node:url";
import { findRepoRoot, loadHierarchicalEnv } from "@waldo/env";
import { defineTestDatabase } from "@waldo/testing/db/global";

const here = path.dirname(fileURLToPath(import.meta.url));
const packageDir = path.resolve(here, "..");
const fileEnv = loadHierarchicalEnv({ dirs: [findRepoRoot(packageDir), packageDir], mode: "test" });

export default defineTestDatabase({
  // The `postgres-test` service from docker-compose.yml unless set.
  adminUrl:
    process.env.TEST_DATABASE_URL ??
    fileEnv.TEST_DATABASE_URL ??
    "postgresql://flamingo:flamingo@localhost:5435/flamingo_test",
  prefix: "waldo_auth",
  // Set it to test this package in two checkouts on one server at once.
  namespace: process.env.TEST_DATABASE_NAMESPACE ?? fileEnv.TEST_DATABASE_NAMESPACE,
  migrationsDir: path.join(packageDir, "../db/prisma/migrations"),
});
