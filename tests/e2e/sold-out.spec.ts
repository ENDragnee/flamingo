import { expect, test, type Browser, type Page } from "@playwright/test";
import { ADMIN, KITCHEN, type E2eAccount } from "./support/accounts.ts";
import { signIn } from "./support/sign-in.ts";

/**
 * The sold-out list on the station and cashier screens (FEATURE-0208, task
 * 8.3) at tablet width. Each browser signs in from its own address, so these
 * use up no other spec's sign-in limit; the items they add are their own.
 */
const unique = () => `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

async function tabletFor(browser: Browser, account: E2eAccount, address: string): Promise<Page> {
  const { baseURL, viewport } = test.info().project.use;
  const context = await browser.newContext({
    baseURL,
    viewport: viewport ?? null,
    extraHTTPHeaders: { "x-forwarded-for": address },
  });
  const page = await context.newPage();
  await signIn(page, account);
  return page;
}

/** Adds to the menu through the API, as the signed-in admin. */
async function add(page: Page, path: string, body: object): Promise<string> {
  return page.evaluate(
    async ([url, json]) => {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: json,
      });
      if (!response.ok) throw new Error(`${url} answered ${response.status}`);
      const { data } = (await response.json()) as { data: { id: string } };
      return data.id;
    },
    [`/api/v1/menu/${path}`, JSON.stringify(body)] as const,
  );
}

test("kitchen staff mark only kitchen items, and the cashier's list follows", async ({
  browser,
}, info) => {
  test.skip(info.project.name !== "tablet", "Station screens are used at tablet width");
  const id = unique();
  const [kitfo, tej] = [`Kitfo ${id}`, `Tej ${id}`];

  // Admin holds every grant, so sees the cashier screen as a cashier does.
  const cashier = await tabletFor(browser, ADMIN, "198.51.100.44");
  const categoryId = await add(cashier, "categories", { name: `Specials ${id}` });
  await add(cashier, "items", { categoryId, name: kitfo, station: "kitchen", price: 48_000 });
  await add(cashier, "items", { categoryId, name: tej, station: "bar", price: 15_000 });
  await cashier.goto("/cashier");
  const everything = cashier.getByRole("region", { name: "Sold out", exact: true });
  await expect(everything.getByRole("button", { name: `Mark ${tej} sold out` })).toBeVisible();

  const kitchen = await tabletFor(browser, KITCHEN, "198.51.100.45");
  await expect(kitchen).toHaveURL(/\/station\/kitchen$/);
  const list = kitchen.getByRole("region", { name: "Sold out", exact: true });
  await expect(list.getByText(kitfo)).toBeVisible();
  await expect(list.getByText(tej)).toHaveCount(0);

  await list.getByRole("button", { name: `Mark ${kitfo} sold out` }).click();
  await expect(list.getByText(`${kitfo} is sold out.`)).toBeVisible();
  // No reload: the `menu.changed` signal refreshes the other screen.
  await everything.getByRole("button", { name: `Make ${kitfo} available` }).click();
  await expect(list.getByRole("button", { name: `Mark ${kitfo} sold out` })).toBeVisible();

  // A station's screen lists its own items, also for someone who may mark both.
  await cashier.goto("/station/bar");
  await expect(everything.getByText(tej)).toBeVisible();
  await expect(everything.getByText(kitfo)).toHaveCount(0);

  await kitchen.context().close();
  await cashier.context().close();
});
