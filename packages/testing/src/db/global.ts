import type { TestProject } from "vitest/node";
import { PROVIDE_KEY } from "./provided";
import { ensureTemplate, type TestDatabaseConfig } from "./template";

export type { TestDatabaseConfig } from "./template";

/**
 * Builds the default export of a Vitest `globalSetup` file: it migrates the
 * template database once per run (or reuses it when the migrations have not
 * changed) and tells the workers where it is.
 *
 * @example
 * // tests/global-setup.ts
 * export default defineTestDatabase({
 *   adminUrl: process.env.TEST_DATABASE_URL!,
 *   prefix: "db",
 *   migrationsDir: fileURLToPath(new URL("../prisma/migrations", import.meta.url)),
 * });
 *
 * // vitest.config.ts
 * test: {
 *   globalSetup: ["./tests/global-setup.ts"],
 *   setupFiles: ["@waldo/testing/db/setup"],
 * }
 */
export function defineTestDatabase(config: TestDatabaseConfig) {
  return async function setup(project: TestProject): Promise<void> {
    project.provide(PROVIDE_KEY, await ensureTemplate(config));
  };
}
