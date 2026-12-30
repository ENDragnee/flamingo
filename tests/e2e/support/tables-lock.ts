import { test as base } from "@playwright/test";
import { whileHolding } from "./port-lock.ts";

/** Any free port: whoever listens on it holds the tables. */
const LOCK_PORT = 3199;

/**
 * Who waits on which table is venue-wide, and "Share evenly" changes it for
 * every table. Projects run at once, so a test that shares the tables and
 * the tests that need theirs to stay as they are take turns: `tablesHeld`
 * waits for the others and holds the tables until the test ends.
 */
export const test = base.extend<{ tablesHeld: void }>({
  tablesHeld: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright reads the fixtures it needs from here
    async ({}, use) => whileHolding(LOCK_PORT, use),
    // Its own limit, so waiting takes nothing from the test's.
    { timeout: 180_000 },
  ],
});
