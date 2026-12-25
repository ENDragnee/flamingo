import { expect, test } from "@playwright/test";
import { ADMIN } from "./support/accounts.ts";
import { signIn } from "./support/sign-in.ts";

// Until the menu API is built (EPIC-02) the screen has only sample data, and
// only when the app is built with this setting (ARCH-007 §9).
test.skip(process.env.NEXT_PUBLIC_API_MOCKS !== "1", "needs NEXT_PUBLIC_API_MOCKS=1");

test.beforeEach(async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/admin/menu");
});

test("admin adds a drink, then changes its price", async ({ page }) => {
  await page.getByRole("button", { name: "Add item" }).click();
  const add = page.getByRole("region", { name: "Add an item" });
  await add.getByLabel("Name").fill("Virgin Mojito");
  await add.getByLabel("Category").selectOption({ label: "Alcohol drinks › Cocktails" });
  await add.getByLabel("Prepared at").selectOption("Bar");
  await add.getByLabel("Price (ETB)").fill("350");
  await add.getByRole("button", { name: "Add item" }).click();

  const row = page.getByRole("row", { name: /Virgin Mojito/ });
  await expect(row).toContainText("350.00 ETB");

  await row.getByRole("button", { name: "Edit Virgin Mojito" }).click();
  const edit = page.getByRole("region", { name: "Edit Virgin Mojito" });
  await edit.getByLabel("Price (ETB)").fill("360.50");
  await edit.getByRole("button", { name: "Save price" }).click();
  await expect(edit.getByText("Saved")).toBeVisible();
  await expect(row).toContainText("360.50 ETB");
});

test("admin drags a category above another, and the menu follows", async ({ page }) => {
  await page.getByRole("button", { name: "Categories", exact: true }).click();
  const panel = page.getByRole("region", { name: "Categories" });
  const rows = panel.getByRole("list").first();
  await rows.getByText("Mains", { exact: true }).dragTo(rows.getByText("Breakfast"));
  await expect(panel.getByText("Mains is now 1 of 6")).toBeVisible();
  await expect(page.getByRole("rowheader").first()).toHaveText("Mains");
});
