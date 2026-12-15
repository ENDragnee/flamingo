import { inject } from "vitest";
import { urlFor, workerName } from "./names";
import { PROVIDE_KEY } from "./provided";

export type { ProvidedTestDatabase, TestDatabaseConfig } from "./template";

/**
 * The URL of this worker's test database, freshly cloned from the migrated
 * template before the current test file started. Requires the
 * `@waldo/testing/db/setup` setup file and a `defineTestDatabase` global setup.
 *
 * @example
 * const db = createDb({ url: testDatabaseUrl() });
 * afterAll(() => db.$disconnect());
 */
export function testDatabaseUrl(): string {
  const provided = inject(PROVIDE_KEY);
  return urlFor(provided.adminUrl, workerName(provided.prefix));
}
