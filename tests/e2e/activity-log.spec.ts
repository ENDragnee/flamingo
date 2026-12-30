import { expect, test, type Page } from "@playwright/test";
import { ADMIN, BARTENDER, CASHIER } from "./support/accounts.ts";
import { yesterday } from "./support/history.ts";
import { signIn } from "./support/sign-in.ts";

/**
 * Admin's activity log (FEATURE-0709, task 9.1) at desktop width, in the
 * desktop project only (`playwright.config.ts`). It looks for the entries of
 * `support/history.ts`, from yesterday: other tests write entries of today
 * while these run, so nothing here counts or lists them all. Its sign-ins come
 * from their own address (198.51.100.240 to .249 are this file's), so they use
 * up no other spec's sign-in limit (ARCH-006 §2).
 */
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.240" } });

const entries = (page: Page) => page.getByRole("list", { name: "Entries" });
const entry = (page: Page, reason: string) =>
  entries(page)
    .getByRole("button")
    .filter({ hasText: `E2E history: ${reason}` });

/** Opens the log from admin's own navigation and asks for yesterday. */
async function openYesterday(page: Page) {
  await signIn(page, ADMIN);
  await page
    .getByRole("navigation", { name: "Screens" })
    .getByRole("link", { name: "Activity log" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Activity log" })).toBeVisible();
  const date = yesterday();
  await page.getByLabel("From", { exact: true }).fill(date);
  await page.getByLabel("To", { exact: true }).fill(date);
  // Today's list has the same history, on top of it until noon, and stays for a
  // moment after the dates are typed: an entry opened there leaves with it.
  await expect(entry(page, "the guests left").locator("time")).toHaveAttribute(
    "datetime",
    new RegExp(`^${date}T`),
  );
  await expect(entry(page, "the keg is empty")).toBeVisible();
}

test("Filter by staff member: only that cashier's entries from yesterday are shown", async ({
  page,
}) => {
  await openYesterday(page);
  await page.getByLabel("Staff member").selectOption(CASHIER.name);

  await expect(entry(page, "the keg is empty")).toHaveCount(0);
  await expect(entry(page, "the guests left")).toContainText(CASHIER.name);
  await expect(entry(page, "the wrong table")).toContainText("Round rejected");
  // Whatever else is listed is that cashier's too.
  const others = entries(page).getByRole("listitem").filter({ hasNotText: CASHIER.name });
  await expect(others).toHaveCount(0);

  await page.getByLabel("Staff member").selectOption(BARTENDER.name);
  await expect(entry(page, "the keg is empty")).toContainText("Menu item marked sold out");
  await expect(entry(page, "the guests left")).toHaveCount(0);
});

test("Money changes: a void is listed, a rejected round and a sold-out item are not", async ({
  page,
}) => {
  await openYesterday(page);
  await page.getByRole("button", { name: "Money changes" }).click();

  await expect(entry(page, "the keg is empty")).toHaveCount(0);
  await expect(entry(page, "the wrong table")).toHaveCount(0);
  await expect(entry(page, "the guests left")).toContainText("Bill voided");
});

test("No editing: an entry shows what changed, with no way to change or delete it", async ({
  page,
}) => {
  await openYesterday(page);
  await entry(page, "the guests left").click();

  const panel = page.getByRole("region", { name: "Entry", exact: true });
  const status = panel
    .getByRole("list", { name: "Changes" })
    .getByRole("listitem")
    .filter({ hasText: "Status" });
  await expect(status).toContainText("Before: open");
  await expect(status).toContainText("After: voided");
  await expect(panel).toContainText(CASHIER.name);

  // The only control in it is the way out, and none on the screen changes the log.
  await expect(panel.getByRole("button")).toHaveText(["Close"]);
  await expect(panel.locator("input, select, textarea, [contenteditable]")).toHaveCount(0);
  await expect(
    page.getByRole("main").getByRole("button", { name: /edit|delete|remove|save/i }),
  ).toHaveCount(0);

  await panel.getByRole("button", { name: "Close" }).click();
  await expect(panel).toHaveCount(0);
  await expect(entry(page, "the guests left")).toBeFocused();
});
