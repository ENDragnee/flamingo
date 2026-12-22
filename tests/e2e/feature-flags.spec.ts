import { expect, test, type Page } from "@playwright/test";
import { ADMIN } from "./support/accounts.ts";
import { signIn } from "./support/sign-in.ts";

/**
 * Feature flags in the staff app (FEATURE-0108, tasks 8.5 and 8.6). A flag is
 * one setting for the whole venue, so these run in the desktop project only
 * (`playwright.config.ts`) and one after another; each leaves the flag as it
 * found it.
 */
test.describe.configure({ mode: "serial" });

function flag(page: Page, key: string) {
  return page.getByRole("region", { name: key, exact: true });
}

async function addRoleTarget(page: Page, key: string, role: string, value: "On" | "Off") {
  const card = flag(page, key);
  await card.getByLabel("Target", { exact: true }).selectOption("Role");
  await card.getByLabel("Role", { exact: true }).selectOption(role);
  await card.getByLabel("Gets", { exact: true }).selectOption(value);
  await card.getByRole("button", { name: "Add target" }).click();
}

async function save(page: Page, key: string) {
  const card = flag(page, key);
  await card.getByRole("button", { name: `Save ${key}` }).click();
  await expect(card.getByRole("status")).toHaveText("Saved");
}

test.beforeEach(async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/admin/flags");
  await expect(page.getByRole("heading", { level: 1, name: "Features" })).toBeVisible();
});

test("a role target can be added and removed", async ({ page }) => {
  await addRoleTarget(page, "stock", "Bartender", "On");
  await save(page, "stock");

  await page.reload();
  const targets = flag(page, "stock").getByRole("list", { name: "Targets of stock" });
  await expect(targets).toContainText("Bartender");
  await expect(flag(page, "stock")).toContainText("Off by default, 1 target");

  await flag(page, "stock").getByRole("button", { name: "Remove Bartender" }).click();
  await save(page, "stock");

  await page.reload();
  await expect(flag(page, "stock").getByRole("list", { name: "Targets of stock" })).toHaveCount(0);
  await expect(flag(page, "stock")).toContainText("No targets");
});

test("a screen behind a flag that is off is hidden", async ({ page }) => {
  const screens = page.getByRole("navigation", { name: "Screens" });
  await expect(screens.getByRole("link", { name: "Room board" })).toBeVisible();

  // Off for admin only: the inn's screens leave admin's navigation at once.
  await addRoleTarget(page, "inn", "Admin", "Off");
  // Saving reloads this browser's flags (the OpenFeature provider).
  const reloaded = page.waitForResponse(
    (response) => response.url().endsWith("/api/v1/feature-flags/effective") && response.ok(),
  );
  await save(page, "inn");
  const effective = (await (await reloaded).json()) as {
    data: { key: string; enabled: boolean }[];
  };
  expect(effective.data).toContainEqual({ key: "inn", enabled: false });
  await expect(screens.getByRole("link", { name: "Room board" })).toHaveCount(0);
  await expect(screens.getByRole("link", { name: "Room status" })).toHaveCount(0);

  // The server refuses the screen too, and sends admin to their first one.
  await page.goto("/rooms");
  await expect(page).toHaveURL(/\/admin\/staff$/);

  await page.goto("/admin/flags");
  await flag(page, "inn").getByRole("button", { name: "Remove Admin" }).click();
  await save(page, "inn");
  await expect(screens.getByRole("link", { name: "Room board" })).toBeVisible();
});
