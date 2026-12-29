import { expect, test, type Page } from "@playwright/test";
import { ADMIN } from "./support/accounts.ts";
import { signIn } from "./support/sign-in.ts";

/**
 * The admin menu screen (FEATURE-0208, task 8.1) at desktop width, in the
 * desktop project only (`playwright.config.ts`). Each test adds its own
 * categories and items. Its sign-ins come from their own address, so they do
 * not use up the desktop project's sign-in limit (ARCH-006 §2).
 */
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.42" } });

const unique = () => `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

async function openMenu(page: Page) {
  await signIn(page, ADMIN);
  await page.goto("/admin/menu");
  await page.getByRole("button", { name: "Categories", exact: true }).click();
  return page.getByRole("region", { name: "Categories" });
}

async function addCategory(page: Page, name: string) {
  const add = page.getByRole("form", { name: "Add a category" });
  await add.getByLabel("Category name").fill(name);
  await add.getByRole("button", { name: "Add category" }).click();
  await expect(add.getByText(`Added ${name}.`)).toBeVisible();
}

test("admin adds a drink, changes its price and gives it more serves", async ({ page }) => {
  const id = unique();
  const drink = `Mojito ${id}`;
  await openMenu(page);
  await addCategory(page, `Cocktails ${id}`);

  await page.getByRole("button", { name: "Add item" }).click();
  const add = page.getByRole("region", { name: "Add an item" });
  await add.getByLabel("Name").fill(drink);
  await add.getByLabel("Category").selectOption({ label: `Cocktails ${id}` });
  await add.getByLabel("Prepared at").selectOption("Bar");
  await add.getByLabel("Price (ETB)").fill("350");
  await add.getByRole("button", { name: "Add item" }).click();
  const row = page.getByRole("row", { name: new RegExp(drink) });
  await expect(row).toContainText("350.00 ETB");

  await row.getByRole("button", { name: `Edit ${drink}` }).click();
  const edit = page.getByRole("region", { name: `Edit ${drink}` });
  await edit.getByLabel("Price (ETB)").fill("360.50");
  await edit.getByRole("button", { name: "Save price" }).click();
  await expect(edit.getByText("Saved")).toBeVisible();

  // One save, several calls: rename, add and put the new one first.
  await edit.getByRole("button", { name: "Add another serve" }).click();
  await edit.getByLabel("Serve", { exact: true }).nth(0).fill("Pitcher");
  await edit.getByLabel("Serve", { exact: true }).nth(1).fill("Glass");
  await edit.getByLabel("Price (ETB)").nth(1).fill("200");
  await edit.getByRole("button", { name: "Move Glass up" }).click();
  await edit.getByRole("button", { name: "Save price" }).click();
  await expect(edit.getByText("Saved")).toBeVisible();

  await page.reload();
  await expect(row).toContainText(/Glass\s*200\.00 ETB\s*Pitcher\s*360\.50 ETB/);
});

test("admin drags a category above another, and the menu keeps the order", async ({ page }) => {
  const id = unique();
  const [mains, snacks] = [`Mains ${id}`, `Snacks ${id}`];
  const panel = await openMenu(page);
  await addCategory(page, mains);
  await addCategory(page, snacks);

  const row = (name: string) => panel.getByRole("listitem").filter({ hasText: name });
  await row(snacks).getByText(snacks).dragTo(row(mains).getByText(mains));
  await expect(panel.getByText(new RegExp(`^${snacks} is now`))).toBeVisible();

  const order = () =>
    page
      .getByRole("group", { name: "Category" })
      .getByRole("button", { name: id })
      .allTextContents();
  await expect.poll(order).toEqual([snacks, mains]);
  await page.reload();
  await expect.poll(order).toEqual([snacks, mains]);
});
