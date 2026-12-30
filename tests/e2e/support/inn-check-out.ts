import type { Browser, Page } from "@playwright/test";
import { test as inn } from "./inn-lock.ts";

/** Calls the API as the signed-in person, and returns the answer's data. */
export async function api<T = { id: string; version: number }>(
  page: Page,
  method: string,
  path: string,
  body?: object,
): Promise<T> {
  return page.evaluate(
    async ([verb, url, json]) => {
      const response = await fetch(url, {
        method: verb,
        headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
        ...(json === null ? {} : { body: json }),
      });
      if (!response.ok) {
        throw new Error(`${verb} ${url} answered ${response.status}: ${await response.text()}`);
      }
      return ((await response.json()) as { data: unknown }).data as never;
    },
    [method, `/api/v1/${path}`, body ? JSON.stringify(body) : null] as const,
  );
}

interface Settings {
  checkInTime: string;
  checkOutTime: string;
  version: number;
}

/**
 * `inn-lock.ts`'s test, with admin while check-out is by 23:59. The night in
 * progress is then yesterday's at almost any hour, so a stay from yesterday
 * to today can be booked and is due out, not overdue. The times are the whole
 * venue's: every test that uses the inn holds it, and a fixture puts them
 * back even when the test fails or runs out of time. `signInAdmin` opens
 * admin's page from the spec's own address.
 */
export const withLateCheckOut = (signInAdmin: (browser: Browser) => Promise<Page>) =>
  inn.extend<{ adminBefore2359: Page }>({
    adminBefore2359: [
      async ({ browser, innHeld: _innHeld }, use) => {
        const admin = await signInAdmin(browser);
        const before = await api<Settings>(admin, "GET", "inn/settings");
        const { checkInTime, checkOutTime } = before;
        await api(admin, "PATCH", "inn/settings", {
          checkInTime,
          checkOutTime: "23:59",
          version: before.version,
        });
        try {
          await use(admin);
        } finally {
          const { version } = await api<Settings>(admin, "GET", "inn/settings");
          await api(admin, "PATCH", "inn/settings", { checkInTime, checkOutTime, version });
          await admin.context().close();
        }
      },
      { timeout: 60_000 },
    ],
  });
