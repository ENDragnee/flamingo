import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as wait } from "node:timers/promises";
import { test as base } from "@playwright/test";

/** Any free port: whoever listens on it holds the tables. */
const LOCK_PORT = 3199;

/**
 * Who waits on which table is venue-wide, and "Share evenly" changes it for
 * every table. Projects run at once, so a test that shares the tables and
 * the tests that need theirs to stay as they are take turns: `tablesHeld`
 * waits for the others and holds the tables until the test ends. The lock
 * is a listening port, so a run that is killed never leaves it behind.
 */
export const test = base.extend<{ tablesHeld: void }>({
  tablesHeld: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright reads the fixtures it needs from here
    async ({}, use) => {
      const lock = createServer();
      for (;;) {
        lock.listen(LOCK_PORT, "127.0.0.1");
        try {
          await once(lock, "listening");
          break;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
          await wait(250);
        }
      }
      await use();
      lock.close();
      await once(lock, "close");
    },
    // Its own limit, so waiting takes nothing from the test's.
    { timeout: 180_000 },
  ],
});
