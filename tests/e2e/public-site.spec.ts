import { expect, type Browser, type Page } from "@playwright/test";
import { ADMIN } from "./support/accounts.ts";
import { test } from "./support/inn-lock.ts";
import { signIn } from "./support/sign-in.ts";
import { SITE_ROOM } from "./support/site-room.ts";

/**
 * The public home page (FEATURE-0807, task 7.1) as a guest sees it, at 375 px
 * and at desktop width. The site's facts are one setting for the whole venue,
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
