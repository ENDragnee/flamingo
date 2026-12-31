import { expect, type Browser, type Page } from "@playwright/test";
import { ADMIN, BARTENDER, KITCHEN, type E2eAccount } from "./support/accounts.ts";
import { signIn } from "./support/sign-in.ts";
import { test as base } from "./support/stock-lock.ts";

/**
 * The stock screen (FEATURE-0908, task 8.1) at 768 px and 375 px. The `stock`
 * flag is one setting for the whole venue, so this runs in the desktop project
 * only (`playwright.config.ts`) and sets the two sizes itself. Each test adds
 * its own items; other specs leave theirs behind, so what is venue-wide is
 * compared with how it was. No amount falls past its low level: that would
 * notify accounts other specs use. "Used today" is in the component tests, as
 * it needs an open business day.
 */
const SIZES = [
  { width: 768, height: 1024 },
  { width: 375, height: 812 },
];

const ROLES = [ADMIN, BARTENDER, KITCHEN].map(({ role }) => role);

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
async function call<T>(page: Page, method: string, path: string, body?: object): Promise<T> {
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

/** Stock on for these roles only, or for nobody. The default stays off, so no ticket uses stock. */
async function setStock(admin: Page, on: boolean) {
  const flags = await call<StockFlag[]>(admin, "GET", "feature-flags");
  const { deploymentDefault, stored } = flags.find(({ key }) => key === "stock")!;
  await call(admin, "PUT", "feature-flags/stock", {
    enabled: true,
    defaultValue: stored?.defaultValue ?? deploymentDefault,
    startsAt: stored?.startsAt ?? null,
    endsAt: stored?.endsAt ?? null,
    targets: [
      ...(stored?.targets ?? []).filter(
        ({ targetType, subjectId }) => targetType !== "role" || !ROLES.includes(subjectId),
      ),
      ...(on ? ROLES.map((subjectId) => ({ targetType: "role", subjectId, value: true })) : []),
    ],
    version: stored?.version ?? null,
  });
}

async function browserFor(browser: Browser, account: E2eAccount, address: string) {
  const { baseURL } = base.info().project.use;
  const context = await browser.newContext({
    baseURL,
    extraHTTPHeaders: { "x-forwarded-for": address },
  });
  const page = await context.newPage();
  await signIn(page, account);
  return page;
}

/**
 * `admin` is signed in while the `stock` flag is held and on for the three
 * roles. It is put back before the next test may have it, also when this one
 * fails or runs out of time.
 */
const test = base.extend<{ admin: Page }>({
  admin: [
    async ({ browser, stockHeld: _stockHeld }, use) => {
      const admin = await browserFor(browser, ADMIN, "198.51.100.62");
      try {
        await setStock(admin, true);
        await use(admin);
      } finally {
        await setStock(admin, false);
        await admin.context().close();
      }
    },
    { timeout: 60_000 },
  ],
});

const unique = () => `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

interface NewItem {
  name: string;
  station?: "bar" | "kitchen";
  category?: string;
  lowAt?: number;
  /** Received once it is added; left out, there is nothing on hand. */
  onHand?: number;
}

/** Adds a 750 ml bottle. It starts low, with nothing on hand, so receiving never crosses downwards. */
async function addItem(admin: Page, { onHand, ...item }: NewItem): Promise<string> {
  const { id } = await call<{ id: string }>(admin, "POST", "stock/items", {
    station: "bar",
    unit: "ml",
    packSize: 750,
    packLabel: "bottle",
    ...item,
  });
  if (onHand) {
    await call(admin, "POST", `stock/items/${id}/receipts`, { quantity: onHand, in: "units" });
  }
  return id;
}

const card = (page: Page, name: string) => page.getByRole("article", { name, exact: true });
const cards = (page: Page) => page.getByRole("list", { name: "Stock items" }).getByRole("article");
const filter = (page: Page, name: RegExp) =>
  page.getByRole("group", { name: "Items to show" }).getByRole("button", { name });

/** Opens the stock screen at `size`, with its list read. */
async function openStock(page: Page, size: (typeof SIZES)[number]) {
  await page.setViewportSize(size);
  await page.goto("/stock");
  await expect(page.getByRole("heading", { level: 1, name: "Stock", exact: true })).toBeVisible();
  await expect(page.getByRole("searchbox", { name: "Search the stock" })).toBeVisible();
}

async function expectNoSidewaysScrolling(page: Page) {
  const wider = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(wider).toBe(0);
}

test("Kitchen opens stock: only kitchen items, and admin switches between the two", async ({
  admin,
  browser,
}) => {
  const id = unique();
  const oil = `Oil ${id}`;
  const gin = `Gin ${id}`;
  await addItem(admin, { name: oil, station: "kitchen" });
  await addItem(admin, { name: gin });
  const kitchen = await browserFor(browser, KITCHEN, "198.51.100.64");

  for (const size of SIZES) {
    await openStock(kitchen, size);
    await expect(card(kitchen, oil)).toBeVisible();
    await expect(card(kitchen, gin)).toHaveCount(0);
    await expect(kitchen.getByRole("group", { name: "Station" })).toHaveCount(0);
    await expectNoSidewaysScrolling(kitchen);

    await openStock(admin, size);
    await expect(card(admin, gin)).toBeVisible();
    await expect(card(admin, oil)).toHaveCount(0);
    await admin
      .getByRole("group", { name: "Station" })
      .getByRole("button", { name: "Kitchen" })
      .click();
    await expect(card(admin, oil)).toBeVisible();
    await expect(card(admin, gin)).toHaveCount(0);
  }
  await kitchen.context().close();
});

test("Spirit on hand: the bottles and the millilitres", async ({ admin, browser }) => {
  const whisky = `Johnnie Walker Black ${unique()}`;
  await addItem(admin, { name: whisky, category: "Spirits", lowAt: 750, onHand: 4_160 });
  const bartender = await browserFor(browser, BARTENDER, "198.51.100.63");

  for (const size of SIZES) {
    await openStock(bartender, size);
    await bartender.getByRole("searchbox", { name: "Search the stock" }).fill(whisky);
    await expect(cards(bartender)).toHaveCount(1);
    await expect(card(bartender, whisky).getByText("5 bottles + 410 ml")).toBeVisible();
    await expect(card(bartender, whisky).getByText("4,160 ml", { exact: true })).toBeVisible();
    await expect(card(bartender, whisky).getByText("Low", { exact: true })).toHaveCount(0);
    await expectNoSidewaysScrolling(bartender);
  }
  await bartender.context().close();
});

test("Low list first: low items lead, and Low shows only them", async ({ admin, browser }) => {
  const id = unique();
  // By category and name the full one would come first.
  const full = `Absinthe ${id}`;
  const low = [`Vermouth ${id}`, `Vodka ${id}`];
  await addItem(admin, { name: full, category: "Aperitifs", lowAt: 750, onHand: 3_000 });
  for (const name of low) {
    await addItem(admin, { name, category: "White spirits", lowAt: 750, onHand: 500 });
  }
  const bartender = await browserFor(browser, BARTENDER, "198.51.100.63");

  for (const size of SIZES) {
    await openStock(bartender, size);
    await expect(card(bartender, full)).toBeVisible();
    const listed = await cards(bartender).evaluateAll((all) =>
      all.map((one) => ({
        name: one.querySelector("h2")?.textContent,
        marked: one.querySelector('[data-slot="badge"]') !== null,
      })),
    );
    const marks = listed.map(({ marked }) => marked);
    expect(marks.lastIndexOf(true)).toBeLessThan(marks.indexOf(false));
    for (const name of low) {
      expect(listed).toContainEqual({ name, marked: true });
    }
    expect(listed).toContainEqual({ name: full, marked: false });

    await filter(bartender, /^Low/).click();
    await expect(card(bartender, full)).toHaveCount(0);
    await expect(cards(bartender)).toHaveCount(listed.filter(({ marked }) => marked).length);
    for (const name of low) {
      await expect(card(bartender, name).getByText("Low", { exact: true })).toBeVisible();
    }
  }
  await bartender.context().close();
});

test("Warning before the first count: it counts what was never counted, and goes with it", async ({
  admin,
}) => {
  const { neverCounted: before } = await call<{ neverCounted: number }>(
    admin,
    "GET",
    "stock/items",
  );
  const warning = admin.getByText(/items have never been counted/);
  const expectWarning = async (count: number) => {
    for (const size of SIZES) {
      await openStock(admin, size);
      if (count === 0) await expect(warning).toHaveCount(0);
      else {
        await expect(warning).toHaveText(
          `${count} items have never been counted. Enter opening counts before switching stock tracking on.`,
        );
      }
      await expectNoSidewaysScrolling(admin);
    }
  };

  const name = unique();
  const ids = [
    await addItem(admin, { name: `Campari ${name}` }),
    await addItem(admin, { name: `Berbere ${name}`, station: "kitchen" }),
  ];
  await expectWarning(before + 2);
  // Nothing on hand and nothing found, so a count moves no stock.
  for (const id of ids) {
    await call(admin, "POST", `stock/items/${id}/counts`, { counted: 0, onHandSeen: 0 });
  }
  await expectWarning(before);
});
