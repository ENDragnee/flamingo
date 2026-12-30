import { expect, type Browser, type Page } from "@playwright/test";
import { ADMIN, FRONT_DESK, OTHER_WAITER, WAITER, type E2eAccount } from "./support/accounts.ts";
import { signIn } from "./support/sign-in.ts";
import { test } from "./support/tables-lock.ts";

/**
 * The Reservations list (FEATURE-0505, task 5.5) at phone and tablet width.
 * Both projects use the one venue at once, so each test makes its own section
 * and guests, looks only at those, and cancels its bookings. Each browser signs in
 * from its own address, so these use up no other spec's sign-in limit.
 */
test.skip(
  ({ viewport }) => viewport === null || viewport.width > 768,
  "At phone and tablet width only",
);

// Who has which table stays as each test sets it, and no table is added while
// another spec shares them out.
test.beforeEach(({ tablesHeld }) => tablesHeld);

const unique = () => `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

/** 198.51.100.100 to .119 are this file's: the first ten for the phone, the rest for the tablet. */
const address = (n: number) =>
  `198.51.100.${(test.info().project.name === "phone" ? 100 : 110) + n}`;

async function browserFor(browser: Browser, account: E2eAccount, n: number): Promise<Page> {
  const { baseURL, viewport, isMobile, hasTouch } = test.info().project.use;
  const context = await browser.newContext({
    baseURL,
    viewport,
    isMobile,
    hasTouch,
    extraHTTPHeaders: { "x-forwarded-for": address(n) },
  });
  const page = await context.newPage();
  await signIn(page, account);
  return page;
}

/** Calls the API as the signed-in person, and returns the answer's data. */
async function api<T = { id: string; version: number }>(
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
      if (!response.ok) {
        throw new Error(`${verb} ${url} answered ${response.status}: ${await response.text()}`);
      }
      const text = await response.text();
      return (text ? (JSON.parse(text) as { data: unknown }).data : undefined) as never;
    },
    [method, `/api/v1/${path}`, body ? JSON.stringify(body) : null] as const,
  );
}

/** The venue's date and time, `minutes` ago, as the booking form sends them. */
function startedAgo(minutes: number) {
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Africa/Addis_Ababa",
    dateStyle: "short",
    timeStyle: "short",
  }).format(Date.now() - minutes * 60_000);
  const [date, time] = parts.split(" ") as [string, string];
  return { date, time };
}

const PHONE_NUMBER = "+251911700800";

/**
 * Books a guest who was due a few minutes ago. That is in Today at any hour:
 * just after midnight too, since a booking still running stays there.
 */
const book = (
  page: Page,
  guestName: string,
  start: { date: string; time: string },
  place: { tableId: string } | { sectionId: string },
) =>
  api(page, "POST", "reservations", {
    guestName,
    phone: PHONE_NUMBER,
    partySize: 4,
    minutes: 120,
    // The section is small, and fills up with the test's own bookings (EPIC-05/D6).
    confirmSectionFull: true,
    ...start,
    ...place,
  });

const row = (page: Page, guestName: string) =>
  page.getByRole("list", { name: "Today" }).getByRole("listitem").filter({ hasText: guestName });

test("Tonight's list: front desk sees today's reservations in time order, live", async ({
  browser,
}) => {
  const id = unique();
  const admin = await browserFor(browser, ADMIN, 0);
  const section = await api(admin, "POST", "venue/sections", { name: `Lounge ${id}` });
  const table = await api(admin, "POST", "venue/tables", {
    sectionId: section.id,
    label: `R-${id.slice(-6)}`,
    seats: 4,
  });
  // The later one first, so the order is the list's own.
  const later = await book(admin, `Later ${id}`, startedAgo(5), { sectionId: section.id });
  const start = startedAgo(20);
  const sooner = await book(admin, `Sooner ${id}`, start, { tableId: table.id });

  const desk = await browserFor(browser, FRONT_DESK, 1);
  const listening = desk.waitForResponse(
    (response) => response.url().includes("/api/realtime/stream") && response.ok(),
  );
  await desk.getByRole("navigation", { name: "Screens" }).getByText("Reservations").click();
  await expect(desk).toHaveURL(/\/reservations$/);
  await expect(desk.getByRole("heading", { level: 1, name: "Reservations" })).toBeVisible();

  await expect(row(desk, id)).toHaveCount(2);
  await expect(row(desk, id).first()).toContainText(`Sooner ${id}`);
  await expect(row(desk, `Sooner ${id}`)).toContainText(start.time);
  await expect(row(desk, `Sooner ${id}`)).toContainText(`R-${id.slice(-6)}`);
  await expect(row(desk, `Sooner ${id}`)).toContainText("4 guests");
  await expect(row(desk, `Sooner ${id}`)).toContainText("Booked");
  await expect(row(desk, `Later ${id}`)).toContainText(`Any table in Lounge ${id}`);
  await expect(row(desk, `Later ${id}`)).toContainText(PHONE_NUMBER);
  // Nothing is wider than the screen.
  expect(
    await desk.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);

  // Someone else cancels: the frame's listener brings it here, with no reload.
  await listening;
  await api(admin, "POST", `reservations/${later.id}/cancel`, {});
  await expect(row(desk, `Later ${id}`)).toContainText("Cancelled", { timeout: 3_000 });

  await api(admin, "POST", `reservations/${sooner.id}/cancel`, {});
  await desk.context().close();
  await admin.context().close();
});

test("Waiter's list: no phone numbers, and Today starts on their tables", async ({ browser }) => {
  const id = unique();
  const admin = await browserFor(browser, ADMIN, 2);
  const section = await api(admin, "POST", "venue/sections", { name: `Lounge ${id}` });
  const staff = await api<{ id: string; email: string }[]>(admin, "GET", "staff");
  const tableFor = async (name: string, account: E2eAccount) => {
    const table = await api(admin, "POST", "venue/tables", {
      sectionId: section.id,
      label: `${name}-${id.slice(-6)}`,
      seats: 4,
    });
    const waiterId = staff.find(({ email }) => email === account.email)!.id;
    await api(admin, "PUT", `venue/tables/${table.id}/waiter`, {
      waiterId,
      version: table.version,
    });
    return table.id;
  };
  const booked = [
    await book(admin, `Mine ${id}`, startedAgo(20), { tableId: await tableFor("M", WAITER) }),
    await book(admin, `Other ${id}`, startedAgo(10), {
      tableId: await tableFor("O", OTHER_WAITER),
    }),
    await book(admin, `Section ${id}`, startedAgo(5), { sectionId: section.id }),
  ];

  const waiter = await browserFor(browser, WAITER, 3);
  await waiter.getByRole("navigation", { name: "Screens" }).getByText("Reservations").click();
  await expect(waiter).toHaveURL(/\/reservations$/);

  await expect(waiter.getByRole("button", { name: "My tables" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(row(waiter, id)).toHaveCount(2);
  await expect(row(waiter, `Other ${id}`)).toHaveCount(0);

  await waiter.getByRole("button", { name: "All", exact: true }).click();
  await expect(row(waiter, id)).toHaveCount(3);
  await expect(row(waiter, `Other ${id}`)).toBeVisible();

  // Neither on the screen nor in what the API sent.
  await expect(waiter.getByRole("list", { name: "Today" })).not.toContainText(PHONE_NUMBER);
  const answer = await api<object>(waiter, "GET", "reservations?view=today");
  expect(JSON.stringify(answer)).toContain(`Mine ${id}`);
  expect(JSON.stringify(answer)).not.toContain(PHONE_NUMBER);

  for (const { id: reservation } of booked) {
    await api(admin, "POST", `reservations/${reservation}/cancel`, {});
  }
  await waiter.context().close();
  await admin.context().close();
});
