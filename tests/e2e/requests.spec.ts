import { expect, type Browser, type Page } from "@playwright/test";
import { FRONT_DESK } from "./support/accounts.ts";
import { test } from "./support/inn-lock.ts";
import { signIn } from "./support/sign-in.ts";
import { SITE_ROOM } from "./support/site-room.ts";

/**
 * Front desk's list of the website's requests (FEATURE-0810, task 10.1), at
 * 768 px and 375 px. It runs in the desktop project only
 * (`playwright.config.ts`) and sets the sizes itself, because one address may
 * send only 10 requests an hour. The switch for requests is venue-wide, so
 * each test holds the inn (`support/inn-lock.ts`). `public-site.spec.ts` sends
 * requests too: a test looks only for its own, by a phone number of its own,
 * and declines them at the end, since each open one is a notice on front
 * desk's and admin's screens. "Date passed" and "Load more" are component
 * tests: no guest can ask for a past date.
 */
const SIZES = [
  { width: 768, height: 1024 },
  { width: 375, height: 812 },
];

/** Each test's first address, for front desk and the guest alike; each retry has the next one. */
const ADDRESS = { oldestFirst: 4, live: 7 };

let desk: Page;
let guest: Page;
let phone: string;
/** Nothing is sent before front desk is signed in, so there is nothing to decline either. */
let signedIn = false;

async function openPage(browser: Browser, address: number) {
  const { baseURL } = test.info().project.use;
  const context = await browser.newContext({
    baseURL,
    extraHTTPHeaders: { "x-forwarded-for": `198.51.100.${address + test.info().retry}` },
  });
  return context.newPage();
}

/** Opens both browsers, front desk signed in, before anything is sent. */
async function start(browser: Browser, address: number) {
  desk = await openPage(browser, address);
  guest = await openPage(browser, address);
  await signIn(desk, FRONT_DESK);
  signedIn = true;
}

/** The venue's date, `days` from today. */
const venueDate = (days: number) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Addis_Ababa",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(Date.now() + days * 86_400_000);

/** Declines this test's open requests, as front desk. */
const declineMine = () =>
  desk.evaluate(async (mine) => {
    const answer = await fetch("/api/v1/requests?view=open");
    if (!answer.ok) throw new Error(`Reading the requests answered ${answer.status}`);
    const { data } = (await answer.json()) as {
      data: { requests: { id: string; phone: string; version: number }[] };
    };
    for (const { id, version } of data.requests.filter((request) => request.phone === mine)) {
      const declined = await fetch(`/api/v1/requests/${id}/decline`, {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
        body: JSON.stringify({ version, reason: "A test" }),
      });
      if (!declined.ok) throw new Error(`Declining answered ${declined.status}`);
    }
  }, phone);

const chip = (name: RegExp) => desk.getByRole("button", { name });
/** This test's cards on the open list. The notices above the list name the guest too. */
const cards = () =>
  desk
    .getByRole("list", { name: "Open requests" })
    .getByRole("listitem")
    .filter({ hasText: phone });

async function expectNoSidewaysScrolling(page: Page) {
  const wider = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(wider).toBe(0);
}

test.beforeEach(({ innHeld: _innHeld }) => {
  signedIn = false;
  // Five requests in 24 hours are all one phone may send.
  phone = `+2519${String(Date.now() + Math.floor(Math.random() * 1e6)).slice(-8)}`;
});

test.afterEach(async ({ innHeld: _innHeld }) => {
  try {
    if (signedIn) await declineMine();
  } finally {
    await desk?.context().close();
    await guest?.context().close();
  }
});

test("Oldest first: the request that came first is at the top", async ({ browser }) => {
  test.setTimeout(60_000);
  await start(browser, ADDRESS.oldestFirst);

  // Without the form. A token younger than 3 seconds is a bot's: its request
  // would be answered the same and never saved.
  const token = await guest.request.get("/api/public/requests/token");
  expect(token.status()).toBe(200);
  const { data } = (await token.json()) as { data: { token: string } };
  await guest.waitForTimeout(3_500);
  const send = async (kind: "room" | "lounge", fields: object) => {
    const answer = await guest.request.post(`/api/public/requests/${kind}`, {
      data: { phone, formToken: data.token, ...fields },
    });
    expect(answer.status()).toBe(201);
  };
  await send("lounge", {
    guestName: "Came First",
    partySize: 2,
    date: venueDate(7),
    time: "20:00",
  });
  await send("room", {
    guestName: "Came Second",
    guests: 2,
    checkInDate: venueDate(40),
    checkOutDate: venueDate(42),
  });

  for (const size of SIZES) {
    await desk.setViewportSize(size);
    await desk.goto("/requests");
    await expect(cards()).toContainText(["Came First", "Came Second"]);
    await expect(cards().first()).toContainText("20:00");
    await expect(cards().last()).toContainText("2 nights");
    await expect(cards().first().getByRole("link", { name: phone })).toHaveAttribute(
      "href",
      `tel:${phone}`,
    );
    await expectNoSidewaysScrolling(desk);

    await chip(/^Table\b/).click();
    const tables = desk.getByRole("list", { name: "Open table requests" });
    await expect(tables.getByRole("listitem").filter({ hasText: phone })).toHaveCount(1);
  }

  await declineMine();
  await chip(/^Declined$/).click();
  const declined = desk
    .getByRole("list", { name: "Declined table requests" })
    .getByRole("listitem")
    .filter({ hasText: phone });
  await expect(declined).toContainText(`Declined by ${FRONT_DESK.name}`);
  await expect(declined).toContainText("Reason: A test");
});

test("Queue updates live: a request from the public form shows within 5 seconds", async ({
  browser,
}) => {
  // Two forms, each at least 3 seconds old before it goes.
  test.setTimeout(90_000);
  await start(browser, ADDRESS.live);

  for (const size of SIZES) {
    const guestName = `Live At ${size.width}`;
    await desk.setViewportSize(size);
    await desk.goto("/requests");
    await expect(chip(/^Open \d+$/)).toBeVisible();
    await expect(cards()).toHaveCount(0);
    // Gone if the page is loaded again.
    await desk.evaluate(() => document.documentElement.setAttribute("data-same-page", ""));

    await guest.goto("/request/room");
    const form = guest.getByRole("form", { name: "Ask for a room" });
    for (const [label, value] of Object.entries({
      "Your name": guestName,
      Phone: phone,
      "Check-in": venueDate(40),
      "Check-out": venueDate(42),
      "Anything else?": "Arriving late",
    })) {
      await form.getByLabel(label).fill(value);
    }
    await form.getByLabel("Room type").selectOption({ label: `${SITE_ROOM.type}, up to 2 guests` });
    await guest.getByRole("button", { name: "Send request" }).click();
    await expect(guest.getByText("Request received. We will call you to confirm.")).toBeVisible({
      timeout: 15_000,
    });

    await expect(cards()).toHaveCount(1, { timeout: 5_000 });
    const card = cards().first();
    await expect(card.getByRole("heading", { name: guestName })).toBeVisible();
    await expect(card).toContainText(SITE_ROOM.type);
    await expect(card).toContainText("Arriving late");
    await expect(card.getByText("Free", { exact: true })).toBeVisible();
    await expect(desk.locator("html[data-same-page]")).toHaveCount(1);
    await expectNoSidewaysScrolling(desk);

    // Decided elsewhere, it leaves the list as well.
    await declineMine();
    await expect(cards()).toHaveCount(0, { timeout: 5_000 });
  }
});
