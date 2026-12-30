import { test as base } from "@playwright/test";
import { whileHolding } from "./port-lock.ts";

/** Any free port but the tables' (`tables-lock.ts`): whoever listens on it holds the inn. */
const LOCK_PORT = 3198;

/**
 * The `inn` flag is venue-wide, and `feature-flags.spec.ts` switches it off
 * for a while, which hides the inn's screens and refuses its API. Spec files
 * run at once, so those tests and the ones that use the inn take turns:
 * `innHeld` waits for the others and holds the inn until the test ends.
 */
export const test = base.extend<{ innHeld: void }>({
  innHeld: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright reads the fixtures it needs from here
    async ({}, use) => whileHolding(LOCK_PORT, use),
    // Its own limit, so waiting takes nothing from the test's.
    { timeout: 180_000 },
  ],
});
