import { expect, mergeTests, type Browser, type Page } from "@playwright/test";
import { ADMIN, KITCHEN, WAITER } from "./support/accounts.ts";
import { test as inn } from "./support/inn-lock.ts";
import { signIn } from "./support/sign-in.ts";
import { SITE_ROOM } from "./support/site-room.ts";
import { test as tables } from "./support/tables-lock.ts";

const test = mergeTests(tables, inn);

/**
 * The public home page (FEATURE-0807, task 7.1), the menu and a table's page
 * (FEATURE-0808, tasks 8.1 and 8.2) and the request forms (FEATURE-0809, task
 * 9.1) as a guest sees them, and `/admin/site`, where admin edits the facts
 * (FEATURE-0811, task 11.1), at 375 px and at desktop width. "Requests switched
 * off" is in `feature-flags.spec.ts`. "Table page shows no staff data" needs an open bill, so it is
 * in `cashier.spec.ts`. The site's facts are one setting for the whole venue,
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

test("Admin changes the opening hours: the home page shows them on reload", async () => {
  const form = admin.getByRole("form", { name: "Guest page" });
  const saved = form.getByText("Saved. Guests see it on their next page load.");
  try {
    for (const [index, size] of SIZES.entries()) {
      const hours = `Bar and lounge 0${7 + index}:30–23:00`;
      await guest.setViewportSize(size);
      await guest.goto("/");
      await expect(footer(guest)).toBeVisible();
      await expect(footer(guest)).not.toContainText(hours);

      await admin.setViewportSize(size);
      await admin.goto("/admin/site");
      await expect(form.getByLabel("Phone", { exact: true })).toHaveValue(FACTS.phone);
      await expectNoSidewaysScrolling(admin);
      await form.getByLabel("Opening hours", { exact: true }).fill(hours);
      // Again if another of the venue's settings was saved meanwhile: the screen asks for that.
      await expect(async () => {
        if (await saved.isHidden()) {
          await form.getByRole("button", { name: "Save" }).click({ timeout: 1_000 });
        }
        await expect(saved).toBeVisible({ timeout: 5_000 });
      }).toPass({ timeout: 20_000 });

      await guest.reload();
      await expect(footer(guest)).toContainText(hours);
      // The other facts are as they were.
      await expect(footer(guest)).toContainText(FACTS.address);
      await expect(footer(guest)).toContainText(FACTS.phone);
    }
  } finally {
    await saveFacts(admin, { hours: FACTS.hours });
  }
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

test.describe("a table's page", () => {
  const id = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const label = `QR-${id.slice(-10)}`;
  const dish = `Doro wat ${id}`;
  const ON_THE_WAY = "A waiter is on the way";
  const OUT_OF_DATE = "This QR code is out of date. Please ask a member of staff.";

  interface QrCode {
    id: string;
    link: string;
    version: number;
  }

  let waiter: Page;
  /** The guest at the table. Calls are limited per address, so this browser has its own. */
  let caller: Page;
  /** The one table these tests change, with its code. */
  let table: QrCode | undefined;

  /** Calls the staff API as the person signed in on `page`, and returns the answer's data. */
  async function api<T>(page: Page, method: string, path: string, body?: object): Promise<T> {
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

  async function addTable(): Promise<QrCode> {
    const section = await api<{ id: string }>(admin, "POST", "venue/sections", {
      name: `Garden ${id}`,
    });
    const added = await api<{ id: string }>(admin, "POST", "venue/tables", {
      sectionId: section.id,
      label,
      seats: 4,
    });
    return readCode(added.id);
  }

  async function readCode(tableId: string): Promise<QrCode> {
    const codes = await api<QrCode[]>(admin, "GET", "venue/tables/qr-codes");
    return codes.find((code) => code.id === tableId)!;
  }

  /** The table's open calls, as every waiter reads them. */
  const openCalls = async () =>
    (await api<{ id: string; table: { id: string } }[]>(waiter, "GET", "calls")).filter(
      (call) => call.table.id === table?.id,
    );

  // Through the API: "Attend" on the screen would also open a bill while a day is open.
  async function attendAll() {
    for (const call of await openCalls()) await api(waiter, "POST", `calls/${call.id}/attend`);
  }

  const callButton = () => caller.getByRole("button", { name: "Call waiter" });
  const heading = (name: string) => caller.getByRole("heading", { level: 1, name, exact: true });
  const callCard = () =>
    waiter
      .getByRole("region", { name: "Guest calls" })
      .getByRole("article", { name: label, exact: true });

  /** Presses "Call waiter": again if the click came before the page was ready for it. */
  async function press(answer: string) {
    await expect(async () => {
      await callButton().click({ timeout: 1_000 });
      await expect(caller.getByText(answer)).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 20_000 });
  }

  /** The menu without a call button, at both widths. */
  async function expectOutOfDate(link: string) {
    for (const size of SIZES) {
      await caller.setViewportSize(size);
      await caller.goto(link);
      await expect(heading("Menu")).toBeVisible();
      await expect(caller.getByText(OUT_OF_DATE)).toBeVisible();
      await expect(caller.getByText(dish)).toBeVisible();
      await expect(callButton()).toHaveCount(0);
      await expect(caller.getByText(label)).toHaveCount(0);
      await expectNoSidewaysScrolling(caller);
    }
  }

  test.beforeAll(async ({ browser }) => {
    waiter = await openPage(browser, "198.51.100.94");
    caller = await openPage(browser, "198.51.100.95");
    await signIn(waiter, WAITER);
    await expect(waiter).toHaveURL(/\/floor$/);
    const category = await api<{ id: string }>(admin, "POST", "menu/categories", {
      name: `Stews ${id}`,
    });
    await api(admin, "POST", "menu/items", {
      categoryId: category.id,
      name: dish,
      station: "kitchen",
      price: 39_000,
    });
  });

  // Other specs share out and check the tables: this one comes and goes only while they wait.
  test.beforeEach(async ({ tablesHeld: _tablesHeld }) => {
    table ??= await addTable();
  });

  // Also when a test failed before the last one removed the table.
  test.afterAll(async () => {
    if (table) {
      await attendAll();
      await api(admin, "DELETE", `venue/tables/${table.id}`);
    }
    await waiter?.context().close();
    await caller?.context().close();
  });

  test("Guest calls from the QR page: the call reaches the waiters", async () => {
    for (const size of SIZES) {
      await caller.setViewportSize(size);
      await caller.goto(table!.link);
      await expect(heading(`Table ${label}`)).toBeVisible();
      await expect(caller.getByText(dish)).toBeVisible();
      await expectNoSidewaysScrolling(caller);

      // In sight at the top of the menu; at its end, after the last item and above the footer.
      await expect(callButton()).toBeInViewport({ ratio: 1 });
      await expect(async () => {
        await caller.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        const last = await caller.getByRole("main").getByRole("listitem").last().boundingBox();
        const bar = await caller.getByRole("region", { name: "Call a waiter" }).boundingBox();
        const below = await footer(caller).boundingBox();
        expect(bar!.y).toBeGreaterThanOrEqual(last!.y + last!.height - 1);
        expect(below!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height - 1);
      }).toPass({ timeout: 10_000 });

      await expect(callCard()).toHaveCount(0);
      await press(ON_THE_WAY);
      // No reload: the signal brings it.
      await expect(callCard()).toBeVisible();
      await attendAll();
      await expect(callCard()).toHaveCount(0);
    }
  });

  test("Guest presses twice: the same answer, and still one call", async () => {
    for (const size of SIZES) {
      await caller.setViewportSize(size);
      await caller.goto(table!.link);
      await press(ON_THE_WAY);
      const first = await openCalls();
      expect(first).toHaveLength(1);

      const answered = caller.waitForResponse(/\/api\/public\/tables\/[^/]+\/call$/);
      await callButton().click();
      expect((await answered).status()).toBe(200);
      await expect(caller.getByText(ON_THE_WAY)).toBeVisible();
      expect((await openCalls()).map((call) => call.id)).toEqual([first[0]!.id]);
      await expect(callCard()).toHaveCount(1);

      await attendAll();
      await expect(callCard()).toHaveCount(0);
    }
  });

  test("Old QR after replacement: the menu, and no way to call", async () => {
    const old = await readCode(table!.id);
    await caller.goto(old.link);
    await expect(callButton()).toBeVisible();
    table = await api<QrCode>(admin, "POST", `venue/tables/${old.id}/qr-code`, {
      version: old.version,
    });
    expect(table.link).not.toBe(old.link);

    // The page was open when the code was replaced: it finds out from the press.
    await press(OUT_OF_DATE);
    await expect(callButton()).toHaveCount(0);
    expect(await openCalls()).toHaveLength(0);

    await expectOutOfDate(old.link);
    // One that never existed reads the same.
    await expectOutOfDate("/t/made-up-code");
    await caller.goto(table.link);
    await expect(heading(`Table ${label}`)).toBeVisible();
    await expect(callButton()).toBeVisible();
  });

  test("Removed table: the menu, and no way to call", async () => {
    const { id: tableId, link } = table!;
    await api(admin, "DELETE", `venue/tables/${tableId}`);
    table = undefined;
    await expectOutOfDate(link);
  });
});

test.describe("the request forms", () => {
  const RECEIVED = "Request received. We will call you to confirm.";
  /** A new number for each run and retry: 5 requests in 24 hours are all one may send. */
  const newPhone = () => `+2519${String(Date.now() + Math.floor(Math.random() * 1e6)).slice(-8)}`;

  /** This test's guest: each test and each retry has an address of its own, for the 10 sends an hour. */
  let asker: Page;
  let phone: string;
  /** The stay these tests ask for. */
  let nights: { from: string; to: string };
  let tests = 0;

  /** The venue's date, `days` from today. */
  function venueDate(days: number): string {
    const date = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Addis_Ababa",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(Date.now() + days * 86_400_000);
    expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    return date;
  }

  /** Reads or changes something as admin. */
  const asAdmin = <T>(method: "GET" | "POST", path: string, body?: object): Promise<T> =>
    admin.evaluate(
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

  interface Request {
    id: string;
    phone: string;
    version: number;
    guestName: string;
    partySize: number;
    note: string | null;
    room: { checkInDate: string; checkOutDate: string; roomType: { name: string } | null } | null;
  }

  /** This test's open requests, as front desk reads them. */
  async function openRequests(): Promise<Request[]> {
    const { requests } = await asAdmin<{ requests: Request[] }>("GET", "requests?view=open");
    return requests.filter((request) => request.phone === phone);
  }

  /**
   * Declines them. Each open one is a notice on admin's and front desk's
   * screens, where other specs look for theirs, so none is left waiting. It
   * still counts as one of the phone's five.
   */
  async function declineAll() {
    for (const { id, version } of await openRequests()) {
      await asAdmin("POST", `requests/${id}/decline`, { version, reason: "A test" });
    }
  }

  const form = (name: string) => asker.getByRole("form", { name });
  const send = () => asker.getByRole("button", { name: "Send request" }).click();

  /** Fills the fields by their labels, once the page is ready to take them. */
  async function fill(name: string, fields: Record<string, string>) {
    for (const [label, value] of Object.entries(fields)) {
      await form(name).getByLabel(label).fill(value);
    }
  }

  /** Counts the requests this page sends from now on. */
  function countSends() {
    const sends: string[] = [];
    asker.on("request", (request) => {
      if (request.method() === "POST" && request.url().includes("/api/public/requests/")) {
        sends.push(request.url());
      }
    });
    return sends;
  }

  // The switch for the inn or for requests is never off under them.
  test.beforeEach(async ({ browser, innHeld: _innHeld }) => {
    // 198.51.100.10 to .36: nine tests at most, three tries each.
    asker = await openPage(browser, `198.51.100.${10 + tests * 3 + test.info().retry}`);
    tests += 1;
    phone = newPhone();
    nights = { from: venueDate(40), to: venueDate(42) };
  });

  test.afterEach(async ({ innHeld: _innHeld }) => {
    await declineAll();
    await asker?.context().close();
  });

  test("Request sent: received, and the rooms are as free as before", async () => {
    // Two forms, each at least 3 seconds old before it goes.
    test.setTimeout(60_000);
    const siteRooms = async () => {
      const { types } = await asAdmin<{ types: { roomType: { name: string } }[] }>(
        "GET",
        `inn/availability?from=${nights.from}&to=${nights.to}`,
      );
      return types.find(({ roomType }) => roomType.name === SITE_ROOM.type);
    };
    const freeBefore = await siteRooms();
    expect(freeBefore).toBeDefined();

    for (const size of SIZES) {
      await asker.setViewportSize(size);
      await asker.goto("/request/room");
      await expect(asker.getByText("Nothing is booked until then.")).toBeVisible();
      await fill("Ask for a room", {
        "Your name": "Abebe Kebede",
        Phone: phone,
        "Check-in": nights.from,
        "Check-out": nights.to,
        "Anything else?": `At ${size.width} px`,
      });
      await form("Ask for a room")
        .getByLabel("Room type")
        .selectOption({ label: `${SITE_ROOM.type}, up to 2 guests` });
      await expectNoSidewaysScrolling(asker);
      await send();
      await expect(asker.getByText(RECEIVED)).toBeVisible({ timeout: 15_000 });
      await expect(form("Ask for a room")).toHaveCount(0);
      await expectNoSidewaysScrolling(asker);

      // It did reach front desk: a request thrown away reads the same to the guest.
      const [request, ...others] = await openRequests();
      expect(others).toHaveLength(0);
      expect(request).toMatchObject({
        guestName: "Abebe Kebede",
        partySize: 2,
        note: `At ${size.width} px`,
        room: {
          checkInDate: nights.from,
          checkOutDate: nights.to,
          roomType: { name: SITE_ROOM.type },
        },
      });
      expect(await siteRooms()).toEqual(freeBefore);
      await declineAll();

      await asker.getByRole("main").getByRole("link", { name: "Back to the site" }).click();
      await expect(asker).toHaveURL("/");
    }
  });

  test("Check-out before check-in: flagged, and nothing is sent", async () => {
    const sends = countSends();
    for (const size of SIZES) {
      await asker.setViewportSize(size);
      await asker.goto("/request/room");
      await fill("Ask for a room", {
        "Your name": "Abebe Kebede",
        Phone: phone,
        "Check-in": nights.to,
        "Check-out": nights.from,
      });
      await send();
      const checkOut = form("Ask for a room").getByLabel("Check-out");
      await expect(checkOut).toHaveAccessibleDescription("Check-out must be after check-in");
      await expect(checkOut).toBeFocused();
      await expect(form("Ask for a room").getByLabel("Your name")).toHaveValue("Abebe Kebede");
      await expectNoSidewaysScrolling(asker);
    }
    expect(sends).toHaveLength(0);
    expect(await openRequests()).toHaveLength(0);
  });

  test("Date in the past: the table's date is flagged, and nothing is saved", async () => {
    test.setTimeout(60_000);
    for (const size of SIZES) {
      await asker.setViewportSize(size);
      await asker.goto("/request/lounge");
      await fill("Ask for a table", {
        "Your name": "Saba Tesfaye",
        Phone: phone,
        Date: venueDate(-1),
        Time: "20:00",
        "Number of guests": "6",
      });
      await send();
      // Only the server knows the date at the venue.
      const date = form("Ask for a table").getByLabel("Date");
      await expect(date).toHaveAccessibleDescription("Choose today or a later date", {
        timeout: 15_000,
      });
      await expect(date).toBeFocused();
      await expect(form("Ask for a table").getByLabel("Time")).toHaveValue("20:00");
      await expectNoSidewaysScrolling(asker);
    }
    expect(await openRequests()).toHaveLength(0);
  });

  test("Sixth request: refused, with a message to call", async () => {
    test.setTimeout(90_000);
    // The first five without the page. A token younger than 3 seconds is a bot's:
    // its request would be answered the same and never counted.
    const token = await asker.request.get("/api/public/requests/token");
    expect(token.status()).toBe(200);
    const { data } = (await token.json()) as { data: { token: string } };
    await asker.waitForTimeout(3_500);
    for (let sent = 1; sent <= 5; sent++) {
      const answer = await asker.request.post("/api/public/requests/lounge", {
        data: {
          guestName: `Saba Tesfaye ${sent}`,
          phone,
          date: venueDate(7),
          time: "20:00",
          partySize: 6,
          formToken: data.token,
        },
      });
      expect(answer.status()).toBe(201);
      expect(await openRequests()).toHaveLength(1);
      await declineAll();
    }

    for (const size of SIZES) {
      await asker.setViewportSize(size);
      await asker.goto("/request/lounge");
      await fill("Ask for a table", {
        "Your name": "Saba Tesfaye",
        Phone: phone,
        Date: venueDate(7),
        Time: "20:00",
      });
      await send();
      await expect(
        asker.getByText(
          `You have sent 5 requests in 24 hours. Please call Flamingo on ${FACTS.phone} instead.`,
        ),
      ).toBeVisible({ timeout: 15_000 });
      await expect(form("Ask for a table").getByLabel("Your name")).toHaveValue("Saba Tesfaye");
      await expectNoSidewaysScrolling(asker);
    }
    expect(await openRequests()).toHaveLength(0);
  });
});
