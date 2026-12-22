import { expect, test, type Browser, type Page } from "@playwright/test";
import { ADMIN } from "./support/accounts.ts";
import { signIn } from "./support/sign-in.ts";

/**
 * Live updates (FEATURE-0106, tasks 6.3, 6.4 and 6.5) over the `redis-sse`
 * transport the test server runs (`playwright.config.ts`). Each browser
 * signs in from its own address, so these use up no other spec's sign-in
 * limit; the accounts they add are their own.
 */
const unique = () => `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

async function adminBrowser(browser: Browser, address: string, phone = false): Promise<Page> {
  const context = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    extraHTTPHeaders: { "x-forwarded-for": address },
    viewport: phone ? { width: 375, height: 812 } : { width: 1280, height: 800 },
    ...(phone ? { isMobile: true, hasTouch: true } : {}),
  });
  const page = await context.newPage();
  await signIn(page, ADMIN);
  return page;
}

/** Opens the staff list and waits until its live-update stream is open. */
async function openStaffListening(page: Page) {
  const listening = page.waitForResponse(
    (response) => response.url().includes("/api/realtime/stream") && response.ok(),
  );
  await page.goto("/admin/staff");
  await expect(page.getByRole("table", { name: "Staff" })).toBeVisible();
  await listening;
}

async function addStaff(page: Page, name: string) {
  const add = page.getByRole("region", { name: "Add staff" });
  await add.getByLabel("Full name").fill(name);
  await add.getByLabel("Email").fill(`live-${unique()}@e2e.flamingo.test`);
  await add.getByLabel("Role").selectOption({ label: "Waiter" });
  await add.getByLabel("Temporary password").fill("e2e first password");
  await add.getByRole("button", { name: "Add staff" }).click();
  await expect(add.getByRole("status")).toContainText(`Added ${name}`);
}

test("a staff change in one browser shows in another within 3 seconds", async ({
  browser,
}, info) => {
  test.skip(info.project.name !== "desktop", "Two admin browsers at desktop width");
  const watching = await adminBrowser(browser, "198.51.100.50");
  const changing = await adminBrowser(browser, "198.51.100.51");
  await openStaffListening(watching);
  await changing.goto("/admin/staff");

  const name = `Live Waiter ${unique()}`;
  await addStaff(changing, name);

  // No reload: the `staff` signal (6.5) refreshes the open list (6.3).
  await expect(
    watching.getByRole("table", { name: "Staff" }).getByRole("row").filter({ hasText: name }),
  ).toBeVisible({ timeout: 3_000 });

  await watching.context().close();
  await changing.context().close();
});

test("offline shows a notice, and reconnecting refetches once", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "The offline notice is checked at phone width");
  const phone = await adminBrowser(browser, "198.51.100.52", true);
  const other = await adminBrowser(browser, "198.51.100.53");
  await openStaffListening(phone);
  const notice = phone.getByText("You're offline.");
  await expect(notice).toHaveCount(0);

  await phone.context().setOffline(true);
  await expect(notice).toBeVisible();

  // A change made while offline: its signal never reaches the phone.
  const name = `Offline Waiter ${unique()}`;
  await other.goto("/admin/staff");
  await addStaff(other, name);
  const row = phone.getByRole("row").filter({ hasText: name });
  await expect(row).toHaveCount(0);

  // Back online: the notice clears and the list is read again.
  await phone.context().setOffline(false);
  await expect(notice).toHaveCount(0);
  await expect(row).toBeVisible();

  await phone.context().close();
  await other.context().close();
});
