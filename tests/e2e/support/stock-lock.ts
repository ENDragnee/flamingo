import { test as base } from "@playwright/test";
import { whileHolding } from "./port-lock.ts";

/** Any free port but the tables' and the inn's: whoever listens on it holds the `stock` flag. */
const LOCK_PORT = 3197;

/**
 * The `stock` flag is one setting for the whole venue. `menu-admin.spec.ts`
 * and `stock.spec.ts` switch it on for some roles for a while,
 * `feature-flags.spec.ts` changes and checks it, and `staff-shell.spec.ts`
 * counts the kitchen's screens. Spec files run at once, so those tests take turns:
 * `stockHeld` waits for the others and holds the flag until the test ends.
 */
export const test = base.extend<{ stockHeld: void }>({
  stockHeld: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright reads the fixtures it needs from here
    async ({}, use) => whileHolding(LOCK_PORT, use),
    // Its own limit, so waiting takes nothing from the test's.
    { timeout: 180_000 },
  ],
});
