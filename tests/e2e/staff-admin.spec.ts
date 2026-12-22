import { expect, test, type Browser, type Page } from "@playwright/test";
import { ADMIN } from "./support/accounts.ts";
import { signIn } from "./support/sign-in.ts";

/**
 * The admin staff screen (FEATURE-0104, task 4.7) at desktop width, in the
 * desktop project only (`playwright.config.ts`). Each test adds its own
 * accounts, so nothing another spec relies on changes. Its sign-ins come from
 * their own address, so they do not use up the desktop project's sign-in
 * limit (ARCH-006 §2).
 */
const CLIENT = { "x-forwarded-for": "198.51.100.40" };
test.use({ extraHTTPHeaders: CLIENT });

async function newPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    viewport: { width: 1280, height: 800 },
    extraHTTPHeaders: CLIENT,
  });
  return context.newPage();
}

async function openStaff(page: Page) {
  await signIn(page, ADMIN);
  await page.goto("/admin/staff");
  await expect(page.getByRole("heading", { level: 1, name: "Staff" })).toBeVisible();
}

async function addWaiter(page: Page, name: string, email: string, password: string) {
  const add = page.getByRole("region", { name: "Add staff" });
  await add.getByLabel("Full name").fill(name);
  await add.getByLabel("Email").fill(email);
  await add.getByLabel("Role").selectOption({ label: "Waiter" });
  await add.getByLabel("Temporary password").fill(password);
  await add.getByRole("button", { name: "Add staff" }).click();
  await expect(add.getByRole("status")).toContainText(`Added ${name}`);
}

const unique = () => `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

test("a deactivated waiter is sent to sign-in on their next action", async ({ page, browser }) => {
  const id = unique();
  const waiter = {
    name: `Meron Waiter ${id}`,
    email: `staff-admin-${id}@e2e.flamingo.test`,
    temporary: "e2e first password",
    chosen: "e2e chosen password",
  };

  await openStaff(page);
  await addWaiter(page, waiter.name, waiter.email, waiter.temporary);
  const row = page.getByRole("row").filter({ hasText: waiter.email });
  await expect(row).toContainText("Temporary password");

  // The waiter signs in in their own browser, changes the temporary password and works.
  const waiterPage = await newPage(browser);
  await signIn(waiterPage, { email: waiter.email, password: waiter.temporary });
  await expect(waiterPage).toHaveURL(/\/change-password$/);
  await waiterPage.getByLabel("Current password").fill(waiter.temporary);
  await waiterPage.getByLabel("New password", { exact: true }).fill(waiter.chosen);
  await waiterPage.getByLabel("Confirm new password").fill(waiter.chosen);
  await waiterPage.getByRole("button", { name: "Change password" }).click();
  await expect(waiterPage).toHaveURL(/\/floor$/);

  // Admin deactivates them.
  await page.getByRole("button", { name: `Manage ${waiter.name}` }).click();
  const panel = page.getByRole("region", { name: `Manage ${waiter.name}` });
  await panel.getByRole("button", { name: "Deactivate", exact: true }).click();
  await panel.getByRole("button", { name: `Deactivate ${waiter.name}` }).click();
  await expect(row).toContainText("Deactivated");

  // Their next action finds them signed out.
  await waiterPage.reload();
  await expect(waiterPage).toHaveURL(/\/sign-in$/);
  // And signing in again is refused with the same words as a wrong password.
  await waiterPage.getByLabel("Email").fill(waiter.email);
  await waiterPage.getByLabel("Password", { exact: true }).fill(waiter.chosen);
  await waiterPage.getByRole("button", { name: "Sign in" }).click();
  await expect(waiterPage.getByText("Email or password is incorrect")).toBeVisible();

  // Reactivated, they can sign in again.
  await panel.getByRole("button", { name: "Reactivate" }).click();
  await expect(row).not.toContainText("Deactivated");
  await signIn(waiterPage, { email: waiter.email, password: waiter.chosen });
  await expect(waiterPage).toHaveURL(/\/floor$/);
  await waiterPage.context().close();
});

test("the forms show the server's refusals", async ({ page }) => {
  const id = unique();
  const email = `staff-admin-${id}@e2e.flamingo.test`;
  await openStaff(page);

  // A taken email is refused beside its field.
  await addWaiter(page, `Liya Waiter ${id}`, email, "e2e first password");
  const add = page.getByRole("region", { name: "Add staff" });
  await add.getByLabel("Full name").fill(`Liya Again ${id}`);
  await add.getByLabel("Email").fill(email);
  await add.getByLabel("Role").selectOption({ label: "Waiter" });
  await add.getByLabel("Temporary password").fill("e2e first password");
  await add.getByRole("button", { name: "Add staff" }).click();
  await expect(add.getByLabel("Email")).toHaveAccessibleDescription("This email is already taken");

  // Admin cannot deactivate or reset their own account.
  await page.getByRole("button", { name: `Manage ${ADMIN.name}` }).click();
  const self = page.getByRole("region", { name: `Manage ${ADMIN.name}` });
  await self.getByRole("button", { name: "Deactivate", exact: true }).click();
  await self.getByRole("button", { name: "Deactivate my account" }).click();
  await expect(self.getByText("You cannot do this to your own account")).toBeVisible();

  await self.getByLabel("Temporary password").fill("e2e reset password");
  await self.getByRole("button", { name: "Reset password" }).click();
  await expect(self.getByText("You cannot do this to your own account").last()).toBeVisible();

  // Nor take the last active admin out of the admin role.
  await self.getByLabel("Role").selectOption({ label: "Waiter" });
  await self.getByRole("button", { name: "Save changes" }).click();
  await expect(
    self.getByText("Keep at least one active admin: this is the last one"),
  ).toBeVisible();

  // A password reset sets a temporary password on someone else's account.
  await page.getByRole("button", { name: `Manage Liya Waiter ${id}` }).click();
  const other = page.getByRole("region", { name: `Manage Liya Waiter ${id}` });
  await other.getByLabel("Temporary password").fill("e2e reset password");
  await other.getByRole("button", { name: "Reset password" }).click();
  await expect(other.getByRole("status").filter({ hasText: "Password reset" })).toBeVisible();
});
