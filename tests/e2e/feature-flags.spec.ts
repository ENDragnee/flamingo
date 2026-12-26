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

/** A flag's card, named by its module ("Stock" for `stock`). */
function flag(page: Page, label: string) {
  return page.getByRole("region", { name: label, exact: true });
}

async function addRoleTarget(page: Page, label: string, role: string, value: "On" | "Off") {
  const card = flag(page, label);
  await card.getByLabel("Target", { exact: true }).selectOption("Role");
  await card.getByLabel("Role", { exact: true }).selectOption(role);
  await card.getByLabel("Gets", { exact: true }).selectOption(value);
  await card.getByRole("button", { name: "Add target" }).click();
}

async function save(page: Page, label: string) {
  const card = flag(page, label);
  await card.getByRole("button", { name: `Save ${label}` }).click();
  await expect(card.getByRole("status")).toHaveText("Saved");
}

test.beforeEach(async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/admin/flags");
  await expect(page.getByRole("heading", { level: 1, name: "Features" })).toBeVisible();
});

test("a role target can be added and removed", async ({ page }) => {
  await addRoleTarget(page, "Stock", "Bartender", "On");
  await save(page, "Stock");

  await page.reload();
  const targets = flag(page, "Stock").getByRole("list", { name: "Targets of Stock" });
  await expect(targets).toContainText("Bartender");
  await expect(flag(page, "Stock")).toContainText("Off by default, 1 target");

  await flag(page, "Stock").getByRole("button", { name: "Remove Bartender" }).click();
  await save(page, "Stock");

  await page.reload();
  await expect(flag(page, "Stock").getByRole("list", { name: "Targets of Stock" })).toHaveCount(0);
  await expect(flag(page, "Stock")).toContainText("No targets");
});

test("a screen behind a flag that is off is hidden", async ({ page }) => {
  const screens = page.getByRole("navigation", { name: "Screens" });
  await expect(screens.getByRole("link", { name: "Room board" })).toBeVisible();

  // Off for admin only: the inn's screens leave admin's navigation at once.
  await addRoleTarget(page, "Inn", "Admin", "Off");
  // Saving reloads this browser's flags (the OpenFeature provider).
  const reloaded = page.waitForResponse(
    (response) => response.url().endsWith("/api/v1/feature-flags/effective") && response.ok(),
  );
  await save(page, "Inn");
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
  await flag(page, "Inn").getByRole("button", { name: "Remove Admin" }).click();
  await save(page, "Inn");
  await expect(screens.getByRole("link", { name: "Room board" })).toBeVisible();
});

test("each switchable module is named, and required modules are listed as always on", async ({
  page,
}) => {
  for (const name of ["Stock", "Lounge reservations", "Inn", "Website requests", "Reports"]) {
    await expect(flag(page, name)).toBeVisible();
  }
  await expect(flag(page, "Stock")).toContainText("Flag stock. Switched off");
  const required = page.getByRole("list", { name: "Required modules" });
  for (const name of ["Staff", "Settings", "Menu", "Tables", "Service", "Billing"]) {
    await expect(required).toContainText(`${name}: always on`);
  }
});

test("switching a module off hides its screens and refuses its permissions, admin included", async ({
  page,
}) => {
  // Off for everyone (default off, no targets). `stock` has no screens or
  // permissions until EPIC-09, so the inn module shows the same switch.
  const card = flag(page, "Inn");
  await card.getByLabel("Default", { exact: true }).selectOption("Off");
  await save(page, "Inn");
  const screens = page.getByRole("navigation", { name: "Screens" });
  await expect(screens.getByRole("link", { name: "Room board" })).toHaveCount(0);

  // The API refuses its permission to admin too.
  const effective = await page.request.get("/api/v1/feature-flags/effective");
  expect(await effective.json()).toMatchObject({
    data: expect.arrayContaining([{ key: "inn", enabled: false }]),
  });
  await page.goto("/bookings");
  await expect(page).toHaveURL(/\/admin\/staff$/);

  await page.goto("/admin/flags");
  await flag(page, "Inn").getByLabel("Default", { exact: true }).selectOption("On");
  await save(page, "Inn");
  await expect(screens.getByRole("link", { name: "Room board" })).toBeVisible();
});
