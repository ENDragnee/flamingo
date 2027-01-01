import { expect, test } from "@playwright/test";
import { ADMIN, CASHIER, WAITER } from "./support/accounts.ts";
import { signIn } from "./support/sign-in.ts";

/**
 * Admin's Reports (FEATURE-0708, task 8.1), and who may not open them
 * (FEATURE-0711, task 11.3), at desktop width, in the desktop project only
 * (`playwright.config.ts`). What needs a sale is in
 * `cashier.spec.ts`, as the venue has one business day at a time. Its sign-ins
 * come from their own address, so they use up no other spec's sign-in limit
 * (ARCH-006 §2).
 */
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.194" } });

test("Range too long: it is refused at its date, and a shorter one is shown", async ({ page }) => {
  await signIn(page, ADMIN);
  await page
    .getByRole("navigation", { name: "Screens" })
    .getByRole("link", { name: "Reports" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Reports" })).toBeVisible();
  const revenue = page.getByRole("region", { name: "Revenue", exact: true });
  await expect(revenue).toBeVisible();

  const to = page.getByLabel("To", { exact: true });
  await page.getByLabel("From", { exact: true }).fill("2026-01-01");
  await to.fill("2027-01-31");
  await expect(to).toHaveAccessibleDescription("Choose at most 366 days");
  await expect(revenue).toHaveCount(0);

  // 366 days, the most there can be.
  await to.fill("2027-01-01");
  await expect(revenue).toContainText("1 Jan 2026 to 1 Jan 2027");
  await expect(to).toHaveAccessibleDescription("");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

for (const { scenario, account, home } of [
  { scenario: "Cashier opens reports", account: CASHIER, home: /\/cashier$/ },
  { scenario: "Waiter opens the audit log", account: WAITER, home: /\/floor$/ },
]) {
  test(`${scenario}: no reporting screen opens or is listed, and the API refuses`, async ({
    page,
  }) => {
    await signIn(page, account);
    await expect(page).toHaveURL(home);
    for (const path of ["/admin/reports", "/admin/today", "/admin/audit"]) {
      await page.goto(path);
      await expect(page).toHaveURL(home);
    }

    const screens = page.getByRole("navigation", { name: "Screens" });
    await expect(screens.getByRole("link", { name: "My day" })).toBeVisible();
    for (const name of ["Overview", "Reports", "Activity log"]) {
      await expect(screens.getByRole("link", { name, exact: true })).toHaveCount(0);
    }

    // 403 before the query is read, so a date that is none changes nothing.
    for (const path of ["reports/revenue?from=yesterday", "reports/dashboard", "audit"]) {
      const answer = await page.request.get(`/api/v1/${path}`);
      expect({ path, status: answer.status() }).toEqual({ path, status: 403 });
    }
  });
}
