import { expect, test, type Browser, type Page } from "@playwright/test";
import { ADMIN, CASHIER, type E2eAccount } from "./support/accounts.ts";
import { signIn } from "./support/sign-in.ts";

/**
 * "Open the day" on the cashier's screen (FEATURE-0302, task 2.5) at tablet
 * width. The venue has one business day at a time, so this runs in one
 * project only and closes the day it opened. Each browser signs in from its
 * own address, so these use up no other spec's sign-in limit.
 */
async function tabletFor(browser: Browser, account: E2eAccount, address: string): Promise<Page> {
  const { baseURL, viewport } = test.info().project.use;
  const context = await browser.newContext({
    baseURL,
    viewport: viewport ?? null,
    extraHTTPHeaders: { "x-forwarded-for": address },
  });
  const page = await context.newPage();
  await signIn(page, account);
  return page;
}

/** Closes the day through the API if one is open, with the cash it expects. */
async function closeDay(page: Page) {
  await page.evaluate(async () => {
    const day = (await (await fetch("/api/v1/day")).json()) as { data: unknown };
    if (!day.data) return;
    const preview = (await (await fetch("/api/v1/day/close")).json()) as {
      data: { expectedCash: number };
    };
    const closed = await fetch("/api/v1/day/close", {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
      body: JSON.stringify({ countedCash: preview.data.expectedCash }),
    });
    if (!closed.ok) throw new Error(`Closing the day answered ${closed.status}`);
  });
}

test("the cashier opens the day, and a second open day is refused", async ({ browser }, info) => {
  test.skip(info.project.name !== "tablet", "The cashier's screen is used at tablet width");
  const cashier = await tabletFor(browser, CASHIER, "198.51.100.46");
  await closeDay(cashier); // Left open when an earlier try failed.
  await cashier.goto("/cashier");

  // A second till that hears no live updates, so its form stays as it is.
  const second = await tabletFor(browser, ADMIN, "198.51.100.47");
  await second.route("**/api/realtime/**", (route) => route.abort());
  await second.goto("/cashier");
  const day = (page: Page) => page.getByRole("region", { name: "Business day" });
  const float = (page: Page) => day(page).getByLabel("Opening float (ETB)");
  await float(second).fill("900");

  await float(cashier).fill("2,000.50");
  await day(cashier).getByRole("button", { name: "Open the day" }).click();
  await expect(day(cashier).getByText("The day is open")).toBeVisible();
  await expect(day(cashier)).toContainText("2,000.50 ETB");
  await expect(day(cashier)).toContainText(`by ${CASHIER.name}`);

  await day(second).getByRole("button", { name: "Open the day" }).click();
  await expect(day(second).getByRole("alert")).toHaveText(
    "The day is already open. The float you entered was not saved.",
  );
  await expect(day(second)).toContainText("2,000.50 ETB");
  await expect(float(second)).toHaveCount(0);

  await closeDay(cashier);
  await cashier.context().close();
  await second.context().close();
});
