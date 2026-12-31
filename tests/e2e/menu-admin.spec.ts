import { expect, type Page } from "@playwright/test";
import { ADMIN } from "./support/accounts.ts";
import { signIn } from "./support/sign-in.ts";
import { test as base } from "./support/stock-lock.ts";

/**
 * The admin menu screen (FEATURE-0208, task 8.1), and the recipes on its item
 * form (FEATURE-0909, task 9.1), at desktop width, in the
 * desktop project only (`playwright.config.ts`). Each test adds its own
 * categories and items. Its sign-ins come from their own address, so they do
 * not use up the desktop project's sign-in limit (ARCH-006 §2).
 */

interface StockFlag {
  key: string;
  deploymentDefault: boolean;
  stored: {
    enabled: boolean;
    defaultValue: boolean;
    startsAt: string | null;
    endsAt: string | null;
    targets: { targetType: "user" | "role"; subjectId: string; value: boolean }[];
    version: number;
  } | null;
}

/** Calls the API as the signed-in person, and returns the answer's data. */
async function call<T = { id: string }>(
  page: Page,
  method: string,
  path: string,
  body?: object,
): Promise<T> {
  return page.evaluate(
    async ([verb, url, json]) => {
      const response = await fetch(url, {
        method: verb,
        headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
        ...(json === null ? {} : { body: json }),
      });
      if (!response.ok) throw new Error(`${verb} ${url} answered ${response.status}`);
      return ((await response.json()) as { data: T }).data;
    },
    [method, `/api/v1/${path}`, body ? JSON.stringify(body) : null] as const,
  );
}

/** Stock on for admin only, or for nobody. The default stays off, so no ticket uses stock. */
async function setStock(admin: Page, on: boolean) {
  const flags = await call<StockFlag[]>(admin, "GET", "feature-flags");
  const { deploymentDefault, stored } = flags.find(({ key }) => key === "stock")!;
  const isAdmins = ({ targetType, subjectId }: { targetType: string; subjectId: string }) =>
    targetType === "role" && subjectId === ADMIN.role;
  await call(admin, "PUT", "feature-flags/stock", {
    enabled: true,
    defaultValue: stored?.defaultValue ?? deploymentDefault,
    startsAt: stored?.startsAt ?? null,
    endsAt: stored?.endsAt ?? null,
    targets: [
      ...(stored?.targets ?? []).filter((target) => !isAdmins(target)),
      ...(on ? [{ targetType: "role", subjectId: ADMIN.role, value: true }] : []),
    ],
    version: stored?.version ?? null,
  });
}

/**
 * `stock` holds the `stock` flag and has it on for admin. It is put back
 * before the next test may have it, also when this one fails or runs out of
 * time. `admin` is a browser of its own, for what a test sets up.
 */
const test = base.extend<{ stock: { admin: Page; switchOff: () => Promise<void> } }>({
  stock: [
    async ({ browser, stockHeld: _stockHeld }, use) => {
      const { baseURL } = base.info().project.use;
      const context = await browser.newContext({
        baseURL,
        extraHTTPHeaders: { "x-forwarded-for": "198.51.100.226" },
      });
      const admin = await context.newPage();
      await signIn(admin, ADMIN);
      try {
        await setStock(admin, true);
        await use({ admin, switchOff: () => setStock(admin, false) });
      } finally {
        await setStock(admin, false);
        await context.close();
      }
    },
    { timeout: 60_000 },
  ],
});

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

test.describe("recipes", () => {
  test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.225" } });

  /** A bar item in a category of its own, added through the API. */
  async function addDrink(admin: Page, name: string, serves: { name: string; price: number }[]) {
    const category = await call(admin, "POST", "menu/categories", { name: `For ${name}` });
    await call(admin, "POST", "menu/items", {
      name,
      categoryId: category.id,
      station: "bar",
      serves,
    });
  }

  const addStock = (admin: Page, name: string) =>
    call<{ id: string; version: number }>(admin, "POST", "stock/items", {
      name,
      station: "bar",
      unit: "ml",
    });

  /** Opens the item's form on the menu screen. */
  async function openItem(page: Page, name: string) {
    await page.goto("/admin/menu");
    await page.getByLabel("Search the menu").fill(name);
    await page.getByRole("button", { name: `Edit ${name}`, exact: true }).click();
    return page.getByRole("region", { name: `Edit ${name}`, exact: true });
  }

  test("admin sets what a single and a double use, beside their prices (Single and double whisky)", async ({
    page,
    stock,
  }) => {
    const id = unique();
    const [whisky, bottle] = [`Whisky ${id}`, `Bottle ${id}`];
    await addDrink(stock.admin, whisky, [
      { name: "Single", price: 25_000 },
      { name: "Double", price: 48_000 },
    ]);
    const { id: stockId } = await addStock(stock.admin, bottle);
    await call(stock.admin, "POST", `stock/items/${stockId}/receipts`, {
      quantity: 200,
      in: "units",
    });

    await signIn(page, ADMIN);
    const edit = await openItem(page, whisky);
    const recipe = (serve: string) =>
      edit.getByRole("group", { name: `Recipe for ${serve}`, exact: true });
    for (const [serve, amount, left] of [
      ["Single", "40", "5 servings left"],
      ["Double", "80", "2 servings left"],
    ] as const) {
      const section = recipe(serve);
      await expect(section).toContainText("is not tracked");
      await section.getByRole("button", { name: "Add stock item" }).click();
      await section.getByLabel("Stock item", { exact: true }).selectOption({ label: bottle });
      await section.getByLabel("Amount (ml)").fill(amount);
      await section.getByRole("button", { name: "Save recipe" }).click();
      await expect(section.getByText("Recipe saved")).toBeVisible();
      await expect(section).toContainText(left);
    }

    // The recipe moved the serve's version on, and the price still saves; then the other way round.
    await edit.getByLabel("Price (ETB)").first().fill("260");
    await edit.getByRole("button", { name: "Save price" }).click();
    await expect(edit.getByText("Saved", { exact: true })).toBeVisible();
    await recipe("Single").getByLabel("Amount (ml)").fill("50");
    await recipe("Single").getByRole("button", { name: "Save recipe" }).click();
    await expect(recipe("Single")).toContainText("4 servings left");

    await openItem(page, whisky);
    await expect(edit.getByLabel("Price (ETB)").first()).toHaveValue("260");
    await expect(recipe("Single").getByLabel("Amount (ml)")).toHaveValue("50");
    await expect(recipe("Double").getByLabel("Amount (ml)")).toHaveValue("80");
  });

  test("a stock item of the other station is refused, at its own row (Station mismatch)", async ({
    page,
    stock,
  }) => {
    const id = unique();
    const [drink, oil] = [`Spritz ${id}`, `Oil ${id}`];
    await addDrink(stock.admin, drink, [{ name: "Regular", price: 30_000 }]);
    const { id: stockId, version } = await addStock(stock.admin, oil);

    await signIn(page, ADMIN);
    const edit = await openItem(page, drink);
    const recipe = edit.getByRole("group", { name: "Recipe", exact: true });
    await recipe.getByRole("button", { name: "Add stock item" }).click();
    const chosen = recipe.getByLabel("Stock item", { exact: true });
    await chosen.selectOption({ label: oil });
    await recipe.getByLabel("Amount (ml)").fill("20");

    // The list offers only bar stock, so it goes to the kitchen once it is chosen.
    await call(stock.admin, "PATCH", `stock/items/${stockId}`, { version, station: "kitchen" });
    await recipe.getByRole("button", { name: "Save recipe" }).click();
    await expect(chosen).toHaveAccessibleDescription(
      `${oil} is kitchen stock; a bar drink can only use bar stock`,
    );

    await openItem(page, drink);
    await expect(recipe).toContainText("is not tracked");
  });

  test("with stock off the recipes are gone, and prices save as before", async ({
    page,
    stock,
  }) => {
    const drink = `Tonic ${unique()}`;
    await addDrink(stock.admin, drink, [{ name: "Regular", price: 9_000 }]);
    await signIn(page, ADMIN);
    const edit = await openItem(page, drink);
    const recipe = edit.getByRole("group", { name: "Recipe", exact: true });
    await expect(recipe).toBeVisible();

    // Away from the page first, so nothing it still asks for is counted.
    await page.goto("about:blank");
    await stock.switchOff();
    const asked: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/api/v1/stock/")) asked.push(request.url());
    });
    await openItem(page, drink);
    await edit.getByLabel("Price (ETB)").fill("95");
    await edit.getByRole("button", { name: "Save price" }).click();
    await expect(edit.getByText("Saved", { exact: true })).toBeVisible();
    await expect(recipe).toHaveCount(0);
    expect(asked).toEqual([]);
  });
});
