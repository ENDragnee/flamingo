import { expect } from "@playwright/test";
import { KITCHEN } from "./support/accounts.ts";
import { signIn } from "./support/sign-in.ts";
import { test } from "./support/stock-lock.ts";

/**
 * The staff frame (FEATURE-0103, task 3.8): the navigation lists only the
 * screens the role opens, and any other screen sends the person back to
 * their own. It holds the `stock` flag, which would add Stock to them.
 */
test("kitchen staff see only the kitchen screen", async ({ page, stockHeld: _stockHeld }) => {
  await signIn(page, KITCHEN);
  await expect(page).toHaveURL(/\/station\/kitchen$/);
  await expect(page.getByRole("heading", { level: 1, name: "Kitchen queue" })).toBeVisible();

  // The sidebar from 860 px, the tab bar below it: one of them is shown. Every
  // role but admin also has "My day", one of v4's optional screens (DEC-0031).
  const screens = page.getByRole("navigation", { name: "Screens" });
  await expect(screens.getByRole("link")).toHaveCount(2);
  await expect(screens.getByRole("link", { name: "My day" })).toBeVisible();
  await expect(screens.getByRole("link", { name: "Kitchen queue" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(screens.getByRole("button", { name: "More" })).toHaveCount(0);

  for (const path of ["/station/bar", "/admin/staff", "/floor", "/cashier"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/station\/kitchen$/);
  }
});
