import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as wait } from "node:timers/promises";

/**
 * Runs `use` while holding a lock that every Playwright worker sees: whoever
 * listens on `port` holds it, and the others wait. A run that is killed
 * never leaves it behind.
 */
export async function whileHolding(port: number, use: () => Promise<void>) {
  const lock = createServer();
  for (;;) {
    lock.listen(port, "127.0.0.1");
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
}
