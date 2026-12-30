import { expect, type Browser, type Page } from "@playwright/test";
import { ADMIN, FRONT_DESK, type E2eAccount } from "./support/accounts.ts";
import { test as inn } from "./support/inn-lock.ts";
import { signIn } from "./support/sign-in.ts";

/**
 * Front desk's room board and bookings (FEATURE-0608, task 8.4) at tablet
 * width, in the tablet project only. Each test adds a room type and rooms of
 * its own, looks only at those and their guests, and removes what the API
 * lets it: a room type can't be removed in v1.
 */

/** 198.51.100.210 to .219 are this file's, so it uses up no other spec's sign-in limit. */
const address = (n: number) => `198.51.100.${210 + n}`;

async function browserFor(browser: Browser, account: E2eAccount, n: number): Promise<Page> {
  const { baseURL, viewport, isMobile, hasTouch } = inn.info().project.use;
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
      return ((await response.json()) as { data: unknown }).data as never;
    },
    [method, `/api/v1/${path}`, body ? JSON.stringify(body) : null] as const,
  );
}

interface Settings {
  checkInTime: string;
  checkOutTime: string;
  version: number;
}

/**
 * Admin, while check-out is by 23:59. The night in progress is then
 * yesterday's at almost any hour, so a stay from yesterday to today can be
 * booked and is due out, not overdue. The times are the whole venue's: every
 * test that uses the inn holds it (`inn-lock.ts`), and a fixture puts them
 * back even when the test fails or runs out of time.
 */
const test = inn.extend<{ adminBefore2359: Page }>({
  adminBefore2359: [
    async ({ browser, innHeld: _innHeld }, use) => {
      const admin = await browserFor(browser, ADMIN, 0);
      const before = await api<Settings>(admin, "GET", "inn/settings");
      const { checkInTime, checkOutTime } = before;
      await api(admin, "PATCH", "inn/settings", {
        checkInTime,
        checkOutTime: "23:59",
        version: before.version,
      });
      try {
        await use(admin);
      } finally {
        const { version } = await api<Settings>(admin, "GET", "inn/settings");
        await api(admin, "PATCH", "inn/settings", { checkInTime, checkOutTime, version });
        await admin.context().close();
      }
    },
    { timeout: 60_000 },
  ],
});

test.skip(({ viewport }) => viewport?.width !== 768, "At tablet width only");

// `feature-flags.spec.ts` switches the inn off for a while.
test.beforeEach(({ innHeld }) => innHeld);

/** Nine digits: a room number has at most ten characters. */
const unique = () => String(Date.now() % 1e6) + String(Math.floor(Math.random() * 900) + 100);

const PHONE_NUMBER = "+251911700800";

const addType = (admin: Page, name: string) =>
  api(admin, "POST", "inn/room-types", { name, maxGuests: 2, nightlyRate: 350_000 });

const addRoom = (admin: Page, number: string, roomTypeId: string) =>
  api(admin, "POST", "inn/rooms", { number, floor: 1, roomTypeId });

async function removeRoom(admin: Page, id: string) {
  const rooms = await api<{ id: string; version: number }[]>(admin, "GET", "inn/rooms");
  const { version } = rooms.find((room) => room.id === id)!;
  await api(admin, "DELETE", `inn/rooms/${id}`, { version });
}

const book = (
  desk: Page,
  fullName: string,
  checkInDate: string,
  checkOutDate: string,
  place: { roomId: string } | { roomTypeId: string },
) =>
  api(desk, "POST", "inn/bookings", {
    fullName,
    surname: "Haile",
    phone: PHONE_NUMBER,
    guests: 2,
    checkInDate,
    checkOutDate,
    ...place,
  });

/** The date `days` after a "YYYY-MM-DD" one. */
function after(date: string, days: number) {
  const moved = new Date(`${date}T00:00:00Z`);
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved.toISOString().slice(0, 10);
}

interface Board {
  today: string;
  currentNight: string;
}

/** The row about `text` in the list called `list`. */
const item = (page: Page, list: string, text: string) =>
  page
    .getByRole("list", { name: list, exact: true })
    .getByRole("listitem")
    .filter({ hasText: text });

/** The tile of the room with exactly this number: a tile's words run together in its text. */
const tile = (page: Page, number: string) =>
  page
    .getByRole("list", { name: "Rooms", exact: true })
    .getByRole("listitem")
    .filter({ has: page.getByText(number, { exact: true }) });

/** Nothing is wider than the screen. */
const expectFits = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);

test("Morning view: rooms due out and bookings due today are marked, and open their booking", async ({
  browser,
  adminBefore2359: admin,
}) => {
  test.slow();
  const id = unique();
  const [leavingRoom, arrivingRoom] = [`${id}A`, `${id}B`];
  const type = await addType(admin, `Double ${id}`);
  const from = await addRoom(admin, leavingRoom, type.id);
  const to = await addRoom(admin, arrivingRoom, type.id);

  const desk = await browserFor(browser, FRONT_DESK, 1);
  const listening = desk.waitForResponse(
    (response) => response.url().includes("/api/realtime/stream") && response.ok(),
  );
  const { today, currentNight } = await api<Board>(desk, "GET", "inn/board");
  const leaving = await book(desk, `Leaving ${id}`, currentNight, today, { roomId: from.id });
  const { folio } = await api<{ folio: { id: string; lines: { id: string }[] } }>(
    desk,
    "POST",
    `inn/bookings/${leaving.id}/check-in`,
    {
      roomId: from.id,
      idDocumentType: "passport",
      idNumber: `EP${id}`,
      version: leaving.version,
    },
  );
  const arriving = await book(desk, `Arriving ${id}`, today, after(today, 2), { roomId: to.id });
  const anyRoom = await book(desk, `Any ${id}`, today, after(today, 1), { roomTypeId: type.id });

  await desk.goto("/rooms");
  await listening;
  await expect(desk.getByRole("heading", { level: 1, name: "Room board" })).toBeVisible();
  await expect(desk.getByText("check-out by 23:59")).toBeVisible();

  const leavingTile = tile(desk, leavingRoom);
  await expect(leavingTile).toContainText(`Leaving ${id}`);
  await expect(leavingTile).toContainText("Occupied");
  await expect(leavingTile).toContainText("Due out");
  await expect(leavingTile).toContainText("Balance 3,500.00 ETB");
  await expect(item(desk, "Departures", `Leaving ${id}`)).toContainText("Due out");

  await expect(tile(desk, arrivingRoom)).toContainText(`Arriving: Arriving ${id}`);
  await expect(tile(desk, arrivingRoom)).toContainText("Arrives today");
  await expect(item(desk, "Arrivals", `Arriving ${id}`)).toContainText(`Room ${arrivingRoom}`);
  await expect(item(desk, "Arrivals", `Any ${id}`)).toContainText(`Any Double ${id}`);
  await expectFits(desk);

  // The board has names and no contact, on the screen and in what the API sent.
  const answer = JSON.stringify(await api<object>(desk, "GET", "inn/board"));
  expect(answer).toContain(`Leaving ${id}`);
  expect(answer).not.toContain(PHONE_NUMBER);
  expect(answer).not.toContain(`EP${id}`);

  // The chip keeps the rooms due out.
  await desk.getByRole("button", { name: /^Due out/ }).click();
  await expect(tile(desk, arrivingRoom)).toHaveCount(0);

  await leavingTile.getByRole("link").click();
  await expect(desk).toHaveURL(new RegExp(`/bookings/${leaving.id}$`));
  await expect(desk.getByRole("heading", { level: 1, name: "Booking", exact: true })).toBeVisible();
  const booking = desk.getByRole("region", { name: "Booking", exact: true });
  await expect(booking).toContainText(`Leaving ${id}`);
  await expect(booking).toContainText(PHONE_NUMBER);
  await expect(booking).toContainText(`Passport EP${id}`);
  await expect(booking).toContainText(`Room ${leavingRoom}`);
  await expectFits(desk);

  // Someone else cancels: the frame's listener brings it to the board, with no reload.
  await desk.goto("/rooms");
  await expect(item(desk, "Arrivals", `Any ${id}`)).toHaveCount(1);
  await api(admin, "POST", `inn/bookings/${anyRoom.id}/cancel`, {});
  await expect(item(desk, "Arrivals", `Any ${id}`)).toHaveCount(0);

  // The night is taken off, so nothing is owed and the guest can leave.
  await api(admin, "POST", `inn/bookings/${arriving.id}/cancel`, {});
  await api(admin, "POST", `inn/folios/${folio.id}/lines/${folio.lines[0]!.id}/reverse`, {
    reason: "Test",
  });
  const { version } = await api(admin, "GET", `inn/bookings/${leaving.id}`);
  await api(admin, "POST", `inn/bookings/${leaving.id}/check-out`, { version });
  await removeRoom(admin, from.id);
  await removeRoom(admin, to.id);
  await desk.context().close();
});

test("Bookings: front desk finds a booking coming up, and opens it", async ({ browser }) => {
  const id = unique();
  const admin = await browserFor(browser, ADMIN, 2);
  const type = await addType(admin, `Twin ${id}`);
  const room = await addRoom(admin, id, type.id);
  const desk = await browserFor(browser, FRONT_DESK, 3);
  const { today } = await api<Board>(desk, "GET", "inn/board");
  const booked = await book(desk, `Saba ${id}`, after(today, 3), after(today, 5), {
    roomTypeId: type.id,
  });

  await desk
    .getByRole("navigation", { name: "Screens" })
    .getByRole("link", { name: "Bookings" })
    .click();
  await expect(desk.getByRole("heading", { level: 1, name: "Bookings" })).toBeVisible();
  await desk.getByRole("button", { name: "Coming up" }).click();
  await desk.getByRole("searchbox", { name: "Search these bookings" }).fill(id);
  await expect(
    desk.getByRole("list", { name: "Coming up", exact: true }).getByRole("listitem"),
  ).toHaveCount(1);
  const row = item(desk, "Coming up", `Saba ${id}`);
  await expect(row).toContainText(PHONE_NUMBER);
  await expect(row).toContainText(`Any Twin ${id}`);
  await expect(row).toContainText("Booked");
  await expectFits(desk);

  await row.getByRole("link").click();
  await expect(desk).toHaveURL(new RegExp(`/bookings/${booked.id}$`));
  await expect(desk.getByRole("region", { name: "Booking", exact: true })).toContainText(
    `Saba ${id}`,
  );

  await api(admin, "POST", `inn/bookings/${booked.id}/cancel`, {});
  await removeRoom(admin, room.id);
  await desk.context().close();
  await admin.context().close();
});
