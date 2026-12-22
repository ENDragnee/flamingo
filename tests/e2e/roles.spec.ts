import { expect, test, type Browser, type Page } from "@playwright/test";
import { ADMIN } from "./support/accounts.ts";
import { signIn } from "./support/sign-in.ts";

/**
 * Next keeps a route it left mounted but hidden (React `<Activity>`), so
 * text lookups keep to what is visible.
 *
 * The roles screens (FEATURE-0109, tasks 9.5 and 9.6) at desktop width, in
 * the desktop project only (`playwright.config.ts`). Each test makes its own
 * roles and accounts, and signs in from its own address.
 */
const ADMIN_ADDRESS = "198.51.100.60";
test.use({ extraHTTPHeaders: { "x-forwarded-for": ADMIN_ADDRESS } });

const unique = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

async function createRole(page: Page, name: string, permissions: string[]) {
  await page.goto("/admin/roles");
  await page.getByRole("link", { name: "New role" }).click();
  await expect(page).toHaveURL(/\/admin\/roles\/new$/);
  await page.getByRole("textbox", { name: "Role name" }).fill(name);
  for (const permission of permissions) {
    await page.getByRole("checkbox", { name: new RegExp(permission) }).check();
  }
  return page;
}

async function addStaff(page: Page, name: string, email: string, role: string) {
  await page.goto("/admin/staff");
  const add = page.getByRole("region", { name: "Add staff" });
  await add.getByLabel("Full name").fill(name);
  await add.getByLabel("Email").fill(email);
  await add.getByLabel("Role").selectOption({ label: role });
  await add.getByLabel("Temporary password").fill("e2e first password");
  await add.getByRole("button", { name: "Add staff" }).click();
  await expect(add.getByRole("status")).toContainText(`Added ${name}`);
}

async function signInAsNew(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    viewport: { width: 1280, height: 800 },
    extraHTTPHeaders: { "x-forwarded-for": "198.51.100.61" },
  });
  const page = await context.newPage();
  await signIn(page, { email, password: "e2e first password" });
  await expect(page).toHaveURL(/\/change-password$/);
  await page.getByLabel("Current password").fill("e2e first password");
  await page.getByLabel("New password", { exact: true }).fill("e2e chosen password");
  await page.getByLabel("Confirm new password").fill("e2e chosen password");
  // Its live-update stream opens with the staff frame, before any change is made.
  const listening = page.waitForResponse(
    (response) => response.url().includes("/api/realtime/stream") && response.ok(),
  );
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page).not.toHaveURL(/\/change-password$/);
  await listening;
  return page;
}

test.beforeEach(async ({ page }) => {
  await signIn(page, ADMIN);
});

test("roles are listed, created with scopes, edited, and deleted with their refusals", async ({
  page,
}) => {
  await page.goto("/admin/roles");
  await expect(page.getByRole("heading", { level: 1, name: "Roles" })).toBeVisible();
  const table = page.getByRole("table", { name: "Roles" });
  await expect(table.getByRole("row").filter({ hasText: "Admin" }).first()).toContainText(
    "Every permission",
  );

  // Create: permissions grouped by module, a scope picked where one exists.
  const name = `Bar runner ${unique()}`;
  await createRole(page, name, ["Open a bill on a table", "Move station tickets"]);
  await expect(page.getByRole("group", { name: /^Service/ })).toBeVisible();
  await page.getByRole("checkbox", { name: "Only bar" }).check();
  await page.getByRole("button", { name: "Create role" }).click();
  await expect(page).toHaveURL(/\/admin\/roles\/edit\?key=/);
  await expect(page.getByRole("checkbox", { name: "Only bar" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Only kitchen" })).not.toBeChecked();

  // Edit: the name changes, the key does not.
  const url = page.url();
  await page.getByRole("textbox", { name: "Role name" }).fill(`${name} (edited)`);
  await page.getByRole("button", { name: "Save role" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  expect(page.url()).toBe(url);

  // A role someone holds can't be deleted.
  await addStaff(
    page,
    `Runner ${unique()}`,
    `roles-${unique()}@e2e.flamingo.test`,
    `${name} (edited)`,
  );
  await page.goto(url);
  await page.getByRole("button", { name: "Delete role" }).click();
  await page.getByRole("button", { name: `Delete ${name} (edited)` }).click();
  await expect(
    page
      .getByText("Staff hold this role: move them to another role first")
      .filter({ visible: true }),
  ).toBeVisible();

  // A role no one holds can.
  const spare = `Spare ${unique()}`;
  await createRole(page, spare, ["Open a bill on a table"]);
  await page.getByRole("button", { name: "Create role" }).click();
  await expect(page).toHaveURL(/\/admin\/roles\/edit\?key=/);
  await page.getByRole("button", { name: "Delete role" }).click();
  await page.getByRole("button", { name: `Delete ${spare}` }).click();
  await expect(page).toHaveURL(/\/admin\/roles$/);
  await expect(page.getByRole("table", { name: "Roles" })).not.toContainText(spare);

  // System roles can't be deleted, and admin can't be edited.
  await page.getByRole("link", { name: "Waiter", exact: true }).click();
  await expect(
    page.getByText("System roles can't be deleted.").filter({ visible: true }),
  ).toBeVisible();
  await page.goto("/admin/roles/edit?key=admin");
  await expect(page.getByText("can't be edited").filter({ visible: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save role" })).toHaveCount(0);
});

test("removing a permission from a role hides its screen in another signed-in browser", async ({
  page,
  browser,
}) => {
  const name = `Floor and cash ${unique()}`;
  await createRole(page, name, ["Open a bill on a table", "Approve or reject rounds"]);
  await page.getByRole("button", { name: "Create role" }).click();
  await expect(page).toHaveURL(/\/admin\/roles\/edit\?key=/);
  const roleUrl = page.url();

  const email = `holder-${unique()}@e2e.flamingo.test`;
  await addStaff(page, `Holder ${unique()}`, email, name);
  const holder = await signInAsNew(browser, email);
  const screens = holder.getByRole("navigation", { name: "Screens" });
  await expect(screens.getByRole("link", { name: "Floor" })).toBeVisible();
  await expect(screens.getByRole("link", { name: "Approvals" })).toBeVisible();

  await page.goto(roleUrl);
  await page.getByRole("checkbox", { name: /Approve or reject rounds/ }).uncheck();
  await page.getByRole("button", { name: "Save role" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();

  // The holder's open screen refreshes on the signal: Approvals is gone.
  await expect(screens.getByRole("link", { name: "Approvals" })).toHaveCount(0);
  await expect(screens.getByRole("link", { name: "Floor" })).toBeVisible();
  // And the screen itself is refused on their next action.
  await holder.goto("/cashier");
  await expect(holder).toHaveURL(/\/floor$/);
  await holder.context().close();
});
