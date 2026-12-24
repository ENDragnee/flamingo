import { expect, test, type Page } from "@playwright/test";
import { temporaryWaiter } from "./support/accounts.ts";
import { signIn } from "./support/sign-in.ts";

/**
 * A temporary password (FEATURE-0103, task 3.12; the staff-access spec's
 * "Temporary password used"): sign-in lands on /change-password, every other
 * screen sends the person back there, and once the password is changed the
 * role's first screen opens. Each project has its own waiter, seeded with a
 * temporary password.
 */
async function fillChange(page: Page, current: string, next: string) {
  await page.getByLabel("Current password").fill(current);
  await page.getByLabel("New password", { exact: true }).fill(next);
  await page.getByLabel("Confirm new password").fill(next);
  await page.getByRole("button", { name: "Change password" }).click();
}

test("a temporary password must be changed before any other screen", async ({ page }, info) => {
  const waiter = temporaryWaiter(info.project.name);
  const chosen = "my own waiter password";

  await signIn(page, waiter);
  await expect(page).toHaveURL(/\/change-password$/);
  await expect(page).toHaveTitle("Change password · Flamingo");
  await expect(
    page.getByRole("heading", { level: 1, name: "Choose a new password" }),
  ).toBeVisible();
  await expect(page.getByText("your password is temporary")).toBeVisible();

  // Every staff screen, the one the role opens included, sends it back.
  for (const path of ["/floor", "/start", "/station/kitchen", "/admin/staff"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/change-password$/);
  }

  // Keeping the temporary password is refused, and what was typed stays.
  await fillChange(page, waiter.password, waiter.password);
  await expect(page.locator("#change-password-error")).toHaveText(
    "Choose a password you are not using now",
  );
  await expect(page.getByLabel("Current password")).toHaveValue(waiter.password);

  await fillChange(page, waiter.password, chosen);
  await expect(page).toHaveURL(/\/floor$/);
  await expect(page.getByRole("heading", { level: 1, name: "Floor" })).toBeVisible();

  // The new password is the one that signs in now.
  await page.context().clearCookies();
  await signIn(page, { email: waiter.email, password: chosen });
  await expect(page).toHaveURL(/\/floor$/);
});

test("a signed-out visit to /change-password goes to sign-in", async ({ page }) => {
  await page.goto("/change-password");
  await expect(page).toHaveURL(/\/sign-in$/);
});
