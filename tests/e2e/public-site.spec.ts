import { expect, type Browser, type Page } from "@playwright/test";
import { ADMIN, KITCHEN } from "./support/accounts.ts";
import { test } from "./support/inn-lock.ts";
import { signIn } from "./support/sign-in.ts";
import { SITE_ROOM } from "./support/site-room.ts";

/**
 * The public home page (FEATURE-0807, task 7.1) and the menu (FEATURE-0808,
 * task 8.1) as a guest sees them, at 375 px and at desktop width. The site's facts are one setting for the whole venue,
 * so these run in the desktop project only (`playwright.config.ts`), one after
 * another, and the facts are put back at the end. Admin signs in once, from
 * an address of its own (ARCH-006 §2).
 */
test.describe.configure({ mode: "serial" });

const SIZES = [
  { width: 375, height: 812 },
  { width: 1280, height: 800 },
];

const FACTS = {
  headline: "One evening, one place",
  address: "Bole Road, Addis Ababa",
  hours: "Bar and lounge 10:00–01:00",
  phone: "+251 900 000 000",
  mapUrl: "https://maps.example.com/flamingo",
};
type Facts = { [Key in keyof typeof FACTS]: string | null };

async function openPage(browser: Browser, address: string) {
  const { baseURL } = test.info().project.use;
  const context = await browser.newContext({
    baseURL,
    extraHTTPHeaders: { "x-forwarded-for": address },
  });
  return context.newPage();
}

const readFacts = (admin: Page) =>
  admin.evaluate(async () => {
    const response = await fetch("/api/v1/settings/site");
    if (!response.ok) throw new Error(`Reading the site's facts answered ${response.status}`);
    return ((await response.json()) as { data: Facts & { version: number } }).data;
  });

/** Saves the facts as admin. Another setting saved meanwhile moves the version on: read it again. */
async function saveFacts(admin: Page, facts: Partial<Facts>) {
  await expect(async () => {
    const { version } = await readFacts(admin);
    const status = await admin.evaluate(
      async (body) => {
        const response = await fetch("/api/v1/settings/site", {
          method: "PATCH",
          headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
          body: JSON.stringify(body),
        });
        return response.status;
      },
      { ...facts, version },
    );
    expect(status).toBe(200);
  }).toPass({ timeout: 15_000 });
}

async function expectNoSidewaysScrolling(page: Page) {
  const wider = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(wider).toBe(0);
}

let admin: Page;
/** A guest: a browser that never signs in. */
let guest: Page;
let before: Facts;

test.beforeAll(async ({ browser }) => {
  admin = await openPage(browser, "198.51.100.227");
  guest = await openPage(browser, "198.51.100.228");
  await signIn(admin, ADMIN);
  const { headline, address, hours, phone, mapUrl } = await readFacts(admin);
  before = { headline, address, hours, phone, mapUrl };
  await saveFacts(admin, FACTS);
});

test.afterAll(async () => {
  if (before) await saveFacts(admin, before);
  await admin?.context().close();
  await guest?.context().close();
});

const siteLinks = (page: Page) => page.getByRole("navigation", { name: "Site" });
const footer = (page: Page) => page.getByRole("contentinfo");

// `feature-flags.spec.ts` switches the inn off for a while, and its link with it.
test("Visitor opens the site: the areas, the phone and the request links", async ({
  innHeld: _innHeld,
}) => {
  for (const size of SIZES) {
    await guest.setViewportSize(size);
    await guest.goto("/");
    await expect(guest.getByRole("heading", { level: 1, name: FACTS.headline })).toBeVisible();
    for (const name of ["Bar and lounge", "Restaurant", "Rooms"]) {
      const area = guest.getByRole("region", { name, exact: true });
      await expect(area.getByRole("heading", { name })).toBeVisible();
      const photo = area.getByRole("img");
      await photo.scrollIntoViewIfNeeded();
      await expect
        .poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth))
        .toBeGreaterThan(0);
    }

    await expect(footer(guest)).toContainText(FACTS.address);
    await expect(footer(guest)).toContainText(FACTS.hours);
    await expect(footer(guest).getByRole("link", { name: "Open the map" })).toHaveAttribute(
      "href",
      FACTS.mapUrl,
    );
    await expect(footer(guest).getByRole("link", { name: FACTS.phone })).toHaveAttribute(
      "href",
      "tel:+251900000000",
    );
    await expectNoSidewaysScrolling(guest);

    // Every link leads somewhere.
    for (const [name, path] of [
      ["Menu", "/menu"],
      ["Book a room", "/request/room"],
      ["Book a table", "/request/lounge"],
    ] as const) {
      await siteLinks(guest).getByRole("link", { name, exact: true }).click();
      await expect(guest).toHaveURL(path);
      await expect(guest.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
      await expectNoSidewaysScrolling(guest);
    }
  }
});

test("Room rates on the home page: the type shows its rate from the inn", async () => {
  for (const size of SIZES) {
    await guest.setViewportSize(size);
    await guest.goto("/");
    const type = guest
      .getByRole("list", { name: "Room types" })
      .getByRole("listitem")
      .filter({ hasText: SITE_ROOM.type });
    await expect(type).toContainText("from 2,400 ETB a night");
    await expect(type).toContainText("Up to 2 guests");
    // A room's number is not for guests (D20).
    await expect(guest.getByText(SITE_ROOM.number, { exact: true })).toHaveCount(0);
    await expectNoSidewaysScrolling(guest);
  }
});

test("Details not filled in yet: no empty phone line", async () => {
  await saveFacts(admin, { phone: null });
  for (const size of SIZES) {
    await guest.setViewportSize(size);
    await guest.goto("/");
    await expect(footer(guest)).toContainText(FACTS.address);
    await expect(footer(guest).getByText("Call", { exact: true })).toHaveCount(0);
    await expect(guest.locator('a[href^="tel:"]')).toHaveCount(0);
  }
  // Set again, it is there on the next load.
  await saveFacts(admin, { phone: FACTS.phone });
  await guest.reload();
  await expect(footer(guest).getByText("Call", { exact: true })).toBeVisible();
});

test("Staff arrives at work: the sign-in page is one click away", async () => {
  for (const size of SIZES) {
    await guest.setViewportSize(size);
    await guest.goto("/");
    await guest.getByRole("link", { name: "Staff sign-in" }).click();
    await expect(guest).toHaveURL("/sign-in");
    await expect(guest.getByRole("heading", { level: 1, name: "Staff sign in" })).toBeVisible();
  }
});

test.describe("the menu", () => {
  // Other specs add to the same menu meanwhile: these look only for their own.
  const id = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const [mains, drinks, honeyWine] = [`Mains ${id}`, `Drinks ${id}`, `Honey wine ${id}`];
  const [kitfo, tej] = [`Kitfo ${id}`, `Tej ${id}`];
  let kitfoItem: MenuItem;

  interface MenuItem {
    id: string;
    serves: { id: string; name: string; version: number }[];
  }

  /** Changes the menu through the staff API, as the person signed in on `page`. */
  async function change<T>(page: Page, method: string, path: string, body: object): Promise<T> {
    return page.evaluate(
      async ([verb, url, json]) => {
        const response = await fetch(url, {
          method: verb,
          headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
          body: json,
        });
        if (!response.ok) throw new Error(`${verb} ${url} answered ${response.status}`);
        return ((await response.json()) as { data: T }).data;
      },
      [method, `/api/v1/menu/${path}`, JSON.stringify(body)] as const,
    );
  }

  const item = (name: string) => guest.getByRole("listitem").filter({ hasText: name });
  const category = (name: string) => guest.getByRole("region", { name, exact: true });

  test.beforeAll(async () => {
    const add = (path: string, body: object) => change<MenuItem>(admin, "POST", path, body);
    const food = await add("categories", { name: mains });
    const bar = await add("categories", { name: drinks });
    const inside = await add("categories", { name: honeyWine, parentId: bar.id });
    kitfoItem = await add("items", {
      categoryId: food.id,
      name: kitfo,
      station: "kitchen",
      description: "Minced beef with mitmita",
      tags: ["Spicy"],
      price: 48_000,
    });
    await add("items", {
      categoryId: inside.id,
      name: tej,
      station: "bar",
      serves: [
        { name: "Glass", price: 12_000 },
        { name: "Bottle", price: 60_000 },
      ],
    });
  });

  test("Plain menu page: the items with their prices, and nothing to call or order with", async () => {
    for (const size of SIZES) {
      await guest.setViewportSize(size);
      await guest.goto("/menu");
      await expect(guest.getByRole("heading", { level: 1, name: "Menu" })).toBeVisible();
      for (const text of ["480.00 ETB", "Minced beef with mitmita", "Spicy"]) {
        await expect(item(kitfo)).toContainText(text);
      }
      await expect(category(drinks).getByRole("heading", { name: honeyWine })).toBeVisible();
      await expect(item(tej)).toContainText("Glass 120.00 ETB");
      await expect(item(tej)).toContainText("Bottle 600.00 ETB");
      await expectNoSidewaysScrolling(guest);

      // The only buttons are the categories to choose from.
      const main = guest.getByRole("main");
      await expect(guest.getByRole("button", { name: /call.*waiter/i })).toHaveCount(0);
      const chips = main.getByRole("group", { name: "Category" }).getByRole("button");
      await expect(main.getByRole("button")).toHaveCount(await chips.count());

      // Again if the click came before the page was ready for it.
      await expect(async () => {
        await chips.filter({ hasText: drinks }).click();
        await expect(item(kitfo)).toHaveCount(0, { timeout: 1_000 });
      }).toPass({ timeout: 15_000 });
      await expect(item(tej)).toBeVisible();
      await expectNoSidewaysScrolling(guest);
    }
  });

  test("Item sold out: the next load says so", async ({ browser }) => {
    await guest.goto("/menu");
    await expect(item(kitfo)).toBeVisible();
    await expect(item(kitfo)).not.toContainText("Sold out");

    const kitchen = await openPage(browser, "198.51.100.93");
    await signIn(kitchen, KITCHEN);
    await expect(kitchen).toHaveURL(/\/station\/kitchen$/);
    await change(kitchen, "PUT", `items/${kitfoItem.id}/sold-out`, { soldOut: true });
    await kitchen.context().close();

    for (const size of SIZES) {
      await guest.setViewportSize(size);
      await guest.reload();
      await expect(item(kitfo)).toContainText("Sold out");
      await expect(item(tej)).not.toContainText("Sold out");
    }
  });

  test("Price change: the next load shows the new price", async () => {
    await guest.goto("/menu");
    await expect(item(kitfo)).toContainText("480.00 ETB");

    const { id: serveId, name, version } = kitfoItem.serves[0]!;
    await change(admin, "PATCH", `items/${kitfoItem.id}/serves/${serveId}`, {
      name,
      price: 52_000,
      version,
    });
    for (const size of SIZES) {
      await guest.setViewportSize(size);
      await guest.reload();
      await expect(item(kitfo)).toContainText("520.00 ETB");
      await expect(item(kitfo)).not.toContainText("480.00 ETB");
    }
  });

  test("Public menu page: no staff, bill, guest or room", async () => {
    for (const size of SIZES) {
      await guest.setViewportSize(size);
      await guest.goto("/menu");
      await expect(item(kitfo)).toBeVisible();
      const page = guest.locator("body");
      for (const secret of [ADMIN.name, KITCHEN.name, ADMIN.email, "Bill total"]) {
        await expect(page).not.toContainText(secret);
      }
      await expect(guest.getByText(SITE_ROOM.number, { exact: true })).toHaveCount(0);
    }
    // Nor in what the page carries but does not draw: who prepares an item is for staff.
    const html = await (await guest.request.get("/menu")).text();
    expect(html).toContain(kitfo);
    for (const secret of [ADMIN.name, KITCHEN.name, ADMIN.email, '\\"station\\"']) {
      expect(html).not.toContain(secret);
    }
  });
});
