import { expect, mergeTests, type Page } from "@playwright/test";
import { ADMIN, FRONT_DESK } from "./support/accounts.ts";
import { test as inn } from "./support/inn-lock.ts";
import { signIn } from "./support/sign-in.ts";
import { test as stock } from "./support/stock-lock.ts";

const test = mergeTests(inn, stock);

/**
 * Feature flags in the staff app (FEATURE-0108, tasks 8.5 and 8.6). A flag is
 * one setting for the whole venue, so these run in the desktop project only
 * (`playwright.config.ts`) and one after another; each leaves the flag as it
 * found it. "Inn switched off" looks at the Overview too (FEATURE-0707, task 7.1). The two that switch the inn off hold it meanwhile (`inn-lock.ts`),
 * and so does the one that switches online requests off, since the tests that
 * look for the request links and forms hold it too. The ones on the stock flag
 * hold that (`stock-lock.ts`).
 */
test.describe.configure({ mode: "serial" });

/**
 * An address of its own: this file signs in six times, which with the other
 * specs on the desktop project's address used up its ten sign-ins a minute.
 */
const CLIENT = { "x-forwarded-for": "198.51.100.99" };
test.use({ extraHTTPHeaders: CLIENT });

/** A flag's card, named by its module ("Stock" for `stock`). */
function flag(page: Page, label: string) {
  return page.getByRole("region", { name: label, exact: true });
}

async function addRoleTarget(page: Page, label: string, role: string, value: "On" | "Off") {
  const card = flag(page, label);
  await card.getByLabel("Target", { exact: true }).selectOption("Role");
  await card.getByLabel("Role", { exact: true }).selectOption(role);
  await card.getByLabel("Gets", { exact: true }).selectOption(value);
  await card.getByRole("button", { name: "Add target" }).click();
}

/**
 * Front desk in a browser of their own, signed in once for the file: sign-in
 * is limited to 10 a minute (`apps/web/src/server/auth.ts`). The inn's screens
 * are theirs to work on; admin has them under Oversight (`expectOversight`).
 */
let desk: Page;

test.beforeAll(async ({ browser }) => {
  const { baseURL } = test.info().project.use;
  desk = await (await browser.newContext({ baseURL, extraHTTPHeaders: CLIENT })).newPage();
  await signIn(desk, FRONT_DESK);
});

test.afterAll(async () => {
  await desk.context().close();
});

/**
 * The inn's screens in front desk's sidebar, read again from the server on
 * "My day", which no flag switches off.
 */
async function expectInnScreens(page: Page, count: 0 | 1) {
  await page.goto("/my-day");
  const screens = page.getByRole("navigation", { name: "Screens" });
  await expect(screens.getByRole("link", { name: "Room board" })).toHaveCount(count);
  await expect(screens.getByRole("link", { name: "Bookings" })).toHaveCount(count);
}

/**
 * The Overview with the inn on or off (FEATURE-0707, task 7.1; EPIC-07's "Inn
 * switched off"), at desktop width and at 768 px.
 */
async function expectOverviewInn(page: Page, count: 0 | 1) {
  const desktop = page.viewportSize()!;
  for (const size of [desktop, { width: 768, height: 1024 }]) {
    await page.setViewportSize(size);
    await page.goto("/admin/today");
    await expect(page.getByRole("region", { name: "Bar", exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Inn", exact: true })).toHaveCount(count);
    for (const label of ["Rooms occupied", "Arrivals", "Departures"]) {
      await expect(page.getByText(label, { exact: true })).toHaveCount(count);
    }
    const wider = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(wider).toBe(0);
  }
  await page.setViewportSize(desktop);
}

/**
 * The request links a guest is offered on the home page (FEATURE-0807, EPIC-08's
 * "Inn switched off on the site"): the table's stays when the room's goes.
 */
async function expectRoomLink(page: Page, count: 0 | 1) {
  await page.goto("/");
  const site = page.getByRole("navigation", { name: "Site" });
  await expect(site.getByRole("link", { name: "Book a table" })).toBeVisible();
  await expect(site.getByRole("link", { name: "Book a room" })).toHaveCount(count);
  await expect(page.locator('a[href="/request/room"]')).toHaveCount(count * 2);
}

/** The inn's screens under Oversight in admin's sidebar, read again from the server. */
async function expectOversight(page: Page, count: 0 | 1) {
  await page.goto("/admin/flags");
  const screens = page.getByRole("navigation", { name: "Screens" });
  await expect(screens.getByRole("link", { name: "Features", exact: true })).toBeVisible();
  for (const name of ["Room board", "Bookings", "Room status"]) {
    await expect(screens.getByRole("link", { name, exact: true })).toHaveCount(count);
  }
}

async function save(page: Page, label: string) {
  const card = flag(page, label);
  await card.getByRole("button", { name: `Save ${label}` }).click();
  await expect(card.getByRole("status")).toHaveText("Saved");
}

test.beforeEach(async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/admin/flags");
  await expect(page.getByRole("heading", { level: 1, name: "Features" })).toBeVisible();
});

/** Puts the inn and online requests back on for everyone when a test failed, or ran out of time, with one off. */
test.afterEach(async ({ page }, { status, expectedStatus }) => {
  if (status === expectedStatus) return;
  await page.evaluate(async () => {
    const flags = (await (await fetch("/api/v1/feature-flags")).json()) as {
      data?: { key: string; stored: { defaultValue: boolean; version: number } | null }[];
    };
    for (const key of ["inn", "requests"]) {
      const stored = flags.data?.find((one) => one.key === key)?.stored;
      if (!stored || stored.defaultValue) continue;
      await fetch(`/api/v1/feature-flags/${key}`, {
        method: "PUT",
        headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
        body: JSON.stringify({
          enabled: true,
          defaultValue: true,
          startsAt: null,
          endsAt: null,
          targets: [],
          version: stored.version,
        }),
      });
    }
  });
});

test("a role target can be added and removed", async ({ page, stockHeld: _stockHeld }) => {
  // The page may be from before this test held the flag.
  await page.reload();
  await addRoleTarget(page, "Stock", "Bartender", "On");
  await save(page, "Stock");

  await page.reload();
  const targets = flag(page, "Stock").getByRole("list", { name: "Targets of Stock" });
  await expect(targets).toContainText("Bartender");
  await expect(flag(page, "Stock")).toContainText("Off by default, 1 target");

  await flag(page, "Stock").getByRole("button", { name: "Remove Bartender" }).click();
  await save(page, "Stock");

  await page.reload();
  await expect(flag(page, "Stock").getByRole("list", { name: "Targets of Stock" })).toHaveCount(0);
  await expect(flag(page, "Stock")).toContainText("No targets");
});

test("a screen behind a flag that is off is hidden", async ({ page, innHeld: _innHeld }) => {
  await expectInnScreens(desk, 1);

  // Off for front desk only: the inn's screens leave their navigation.
  await addRoleTarget(page, "Inn", "Front desk", "Off");
  await save(page, "Inn");
  const effective = await desk.request.get("/api/v1/feature-flags/effective");
  expect(await effective.json()).toMatchObject({
    data: expect.arrayContaining([{ key: "inn", enabled: false }]),
  });
  await expectInnScreens(desk, 0);

  // The server refuses the screen too, and sends front desk to one they still have.
  await desk.goto("/rooms");
  await expect(desk).not.toHaveURL(/\/rooms$/);

  await flag(page, "Inn").getByRole("button", { name: "Remove Front desk" }).click();
  await save(page, "Inn");
  await expectInnScreens(desk, 1);
});

test("each switchable module is named, and required modules are listed as always on", async ({
  page,
  stockHeld: _stockHeld,
}) => {
  await page.reload();
  for (const name of ["Stock", "Lounge reservations", "Inn", "Website requests", "Reports"]) {
    await expect(flag(page, name)).toBeVisible();
  }
  await expect(flag(page, "Stock")).toContainText("Flag stock. Switched off");
  const required = page.getByRole("list", { name: "Required modules" });
  for (const name of ["Staff", "Settings", "Menu", "Tables", "Service", "Billing"]) {
    await expect(required).toContainText(`${name}: always on`);
  }
});

test("switching a module off hides its screens and refuses its permissions, admin included (Inn switched off)", async ({
  page,
  innHeld: _innHeld,
}) => {
  // It reads the Overview six times besides, at two widths.
  test.setTimeout(60_000);
  await expectOversight(page, 1);
  await expectOverviewInn(page, 1);
  await page.goto("/admin/flags");

  // Off for everyone (default off, no targets). `stock` is off to begin with,
  // so the inn module shows the switch.
  const card = flag(page, "Inn");
  await card.getByLabel("Default", { exact: true }).selectOption("Off");
  await save(page, "Inn");
  await expectInnScreens(desk, 0);
  await expectOversight(page, 0);
  await expectRoomLink(page, 0);

  // The API refuses its permissions to front desk, and to admin too.
  for (const { request } of [desk, page]) {
    for (const path of ["board", "bookings", "housekeeping"]) {
      const answer = await request.get(`/api/v1/inn/${path}`);
      expect({ path, status: answer.status() }).toEqual({ path, status: 403 });
    }
  }
  const effective = await page.request.get("/api/v1/feature-flags/effective");
  expect(await effective.json()).toMatchObject({
    data: expect.arrayContaining([{ key: "inn", enabled: false }]),
  });
  await page.goto("/bookings");
  await expect(page).toHaveURL(/\/admin\/today$/);
  await expectOverviewInn(page, 0);
  // Room nights already posted still count in revenue.
  const { data } = (await (await page.request.get("/api/v1/reports/dashboard")).json()) as {
    data: { inn: null; money: { revenue: number; foodAndDrink: number; rooms: number } };
  };
  expect(data.inn).toBeNull();
  expect(data.money.revenue).toBe(data.money.foodAndDrink + data.money.rooms);

  await page.goto("/admin/flags");
  await flag(page, "Inn").getByLabel("Default", { exact: true }).selectOption("On");
  await save(page, "Inn");
  await expectInnScreens(desk, 1);
  await expectOversight(page, 1);
  await expectOverviewInn(page, 1);
  await expectRoomLink(page, 1);
});

test("Requests switched off: the request pages ask guests to call, and a form left open can't send", async ({
  page,
  browser,
  innHeld: _innHeld,
}) => {
  // Four page loads at two widths, and the form's own 3 seconds before it may send.
  test.setTimeout(60_000);
  const { baseURL } = test.info().project.use;
  // An address of its own: sends are limited to 10 an hour from one.
  const context = await browser.newContext({
    baseURL,
    extraHTTPHeaders: { "x-forwarded-for": `198.51.100.${37 + test.info().retry}` },
  });
  const guest = await context.newPage();
  const requestPages = [
    { path: "/request/room", title: "Book a room", form: "Ask for a room" },
    { path: "/request/lounge", title: "Book a table", form: "Ask for a table" },
  ];
  // The phone is `public-site.spec.ts`'s to change, so it may be there or not.
  const closed = guest.getByText(/^Online requests are closed\. Please call Flamingo( on .+)?\.$/);

  // The page may be from before this test held the flag.
  await page.reload();
  await guest.goto("/request/room");
  const form = guest.getByRole("form", { name: "Ask for a room" });
  await form.getByLabel("Your name").fill("Abebe Kebede");
  await form.getByLabel("Phone").fill("0911 000 000");
  await form.getByLabel("Check-in").fill("2030-01-12");
  await form.getByLabel("Check-out").fill("2030-01-14");

  await flag(page, "Website requests").getByLabel("Default", { exact: true }).selectOption("Off");
  await save(page, "Website requests");

  // Sent anyway, from the page that was already open: refused.
  const refused = guest.waitForResponse(/\/api\/public\/requests\/room$/);
  await form.getByRole("button", { name: "Send request" }).click();
  expect((await refused).status()).toBe(403);
  await expect(closed).toBeVisible();
  await expect(form).toHaveCount(0);

  for (const size of [
    { width: 375, height: 812 },
    { width: 1280, height: 800 },
  ]) {
    await guest.setViewportSize(size);
    for (const { path, title } of requestPages) {
      await guest.goto(path);
      await expect(guest.getByRole("heading", { level: 1, name: title })).toBeVisible();
      await expect(closed).toBeVisible();
      await expect(guest.getByRole("form")).toHaveCount(0);
      await expect(guest.locator('a[href^="/request/"]')).toHaveCount(0);
      const wider = await guest.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(wider).toBe(0);
    }
  }

  await flag(page, "Website requests").getByLabel("Default", { exact: true }).selectOption("On");
  await save(page, "Website requests");
  for (const { path, form: name } of requestPages) {
    await guest.goto(path);
    await expect(guest.getByRole("form", { name })).toBeVisible();
  }
  await context.close();
});
