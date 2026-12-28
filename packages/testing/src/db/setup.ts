import { inject } from "vitest";
import { workerName } from "./names";
import { PROVIDE_KEY } from "./provided";
import { cloneTemplate } from "./template";

/**
 * Vitest `setupFiles` target. Before each test file, this worker's database
 * (`<prefix>_w<VITEST_POOL_ID>`, the prefix carrying any namespace) is replaced with a fresh clone of the
 * migrated template, so every file starts from an empty, fully migrated
 * schema and no file sees another's rows.
 */
const provided = inject(PROVIDE_KEY);
if (!provided) {
  throw new Error(
    "@waldo/testing/db/setup needs a globalSetup file that exports defineTestDatabase(...).",
  );
}
await cloneTemplate(provided, workerName(provided.prefix));
