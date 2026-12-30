import { expect, type Browser, type Page } from "@playwright/test";
import { ADMIN, FRONT_DESK, type E2eAccount } from "./support/accounts.ts";
import { test } from "./support/inn-lock.ts";
import { signIn } from "./support/sign-in.ts";

/**
 * The inn's booking form (FEATURE-0609, task 9.1) at tablet width, in the
 * tablet project only. Each test adds a room type of its own with one room,
 * looks only at that type and its guest, and removes what the API lets it: a
 * room type can't be removed in v1.
 */

/** 198.51.100.230 to .239 are this file's, so it uses up no other spec's sign-in limit. */
const address = (n: number) => `198.51.100.${230 + n}`;

test.skip(({ viewport }) => viewport?.width !== 768, "At tablet width only");

// `feature-flags.spec.ts` switches the inn off for a while, and
// `room-board.spec.ts` changes the check-out time.
test.beforeEach(({ innHeld }) => innHeld);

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
      return ((await response.json()) as { data: unknown }).data as never;
    },
    [method, `/api/v1/${path}`, body ? JSON.stringify(body) : null] as const,
  );
}

/** Nine digits: a room number has at most ten characters. */
const unique = () => String(Date.now() % 1e6) + String(Math.floor(Math.random() * 900) + 100);

/** A room type for two guests with one ready room. */
async function addTypeWithRoom(admin: Page, id: string) {
  const type = await api(admin, "POST", "inn/room-types", {
    name: `Double ${id}`,
    maxGuests: 2,
    nightlyRate: 350_000,
  });
  const room = await api(admin, "POST", "inn/rooms", { number: id, floor: 1, roomTypeId: type.id });
  return { type, room };
}

async function removeRoom(admin: Page, id: string) {
  const rooms = await api<{ id: string; version: number }[]>(admin, "GET", "inn/rooms");
  const { version } = rooms.find((room) => room.id === id)!;
  await api(admin, "DELETE", `inn/rooms/${id}`, { version });
}

/** The date `days` after a "YYYY-MM-DD" one. */
function after(date: string, days: number) {
  const moved = new Date(`${date}T00:00:00Z`);
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved.toISOString().slice(0, 10);
}

const today = async (page: Page) => (await api<{ today: string }>(page, "GET", "inn/board")).today;

const form = (page: Page) => page.getByRole("dialog", { name: "New booking" });

/** Opens "New booking" and fills in the guest, the dates and the type. */
async function fillBooking(
  page: Page,
  { guest, from, to, type }: { guest: string; from: string; to: string; type: string },
) {
  await page.getByRole("button", { name: "New booking" }).click();
  await form(page).getByLabel("Guest name").fill(guest);
  await form(page).getByLabel("Phone").fill("0911 700 800");
  await form(page).getByLabel("Check-in", { exact: true }).fill(from);
  await form(page).getByLabel("Check-out", { exact: true }).fill(to);
  await form(page).getByLabel("Guests", { exact: true }).fill("2");
  await form(page).getByRole("radio", { name: type }).check();
}

/** The new booking's own page, from the line that says it was saved. */
async function openSaved(page: Page) {
  await expect(form(page)).toHaveCount(0);
  await page.getByRole("link", { name: "Open the booking" }).click();
  await expect(page).toHaveURL(/\/bookings\/[0-9a-f-]{36}$/);
  return {
    id: page.url().split("/").at(-1)!,
    details: page.getByRole("region", { name: "Booking", exact: true }),
  };
}

test("Book by room type: a booking for 2 nights with no room yet", async ({ browser }) => {
  test.slow();
  const id = unique();
  const admin = await browserFor(browser, ADMIN, 0);
  const { room } = await addTypeWithRoom(admin, id);
  const desk = await browserFor(browser, FRONT_DESK, 1);
  const from = after(await today(desk), 12);

  await desk.goto("/bookings");
  await fillBooking(desk, {
    guest: `Saba ${id}`,
    from,
    to: after(from, 2),
    type: `Double ${id}`,
  });
  await expect(form(desk).getByLabel("Surname")).toHaveValue(id);
  await expect(form(desk).getByText("Check-in from")).toBeVisible();
  await expect(form(desk).getByRole("radio", { name: `Double ${id}` })).toHaveAccessibleName(
    /1 room free/,
  );
  // Nothing is wider than the screen.
  expect(
    await desk.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
  await form(desk).getByRole("button", { name: "Save booking" }).click();

  const saved = await openSaved(desk);
  await expect(saved.details).toContainText(`Saba ${id}`);
  await expect(saved.details).toContainText(`Any Double ${id}`);
  await expect(saved.details).toContainText("2 nights");

  await api(admin, "POST", `inn/bookings/${saved.id}/cancel`, {});
  await removeRoom(admin, room.id);
  await desk.context().close();
  await admin.context().close();
});

test("Fully booked type: the booking is refused and the full night is shown", async ({
  browser,
}) => {
  test.slow();
  const id = unique();
  const admin = await browserFor(browser, ADMIN, 2);
  const { type, room } = await addTypeWithRoom(admin, id);
  const desk = await browserFor(browser, FRONT_DESK, 3);
  const from = after(await today(desk), 12);
  // The type's only room is taken on the second night.
  const other = await api(admin, "POST", "inn/bookings", {
    fullName: `Other ${id}`,
    surname: "Other",
    phone: "+251911700800",
    guests: 1,
    checkInDate: after(from, 1),
    checkOutDate: after(from, 2),
    roomTypeId: type.id,
  });

  await desk.goto("/bookings");
  await fillBooking(desk, {
    guest: `Late ${id}`,
    from,
    to: after(from, 2),
    type: `Double ${id}`,
  });
  await expect(form(desk).getByRole("radio", { name: `Double ${id}` })).toHaveAccessibleName(
    /Full on the night of/,
  );
  await form(desk).getByRole("button", { name: "Save booking" }).click();
  const day = new Date(`${after(from, 1)}T00:00:00Z`).getUTCDate();
  await expect(form(desk).getByRole("alert")).toContainText(
    new RegExp(`Every Double ${id} is booked on ${day} \\w+$`),
  );
  // What was typed stays, and without the full night it is saved.
  await expect(form(desk).getByLabel("Guest name")).toHaveValue(`Late ${id}`);
  await form(desk).getByLabel("Check-out", { exact: true }).fill(after(from, 1));
  await form(desk).getByRole("button", { name: "Save booking" }).click();
  const saved = await openSaved(desk);
  await expect(saved.details).toContainText("1 night");

  await api(admin, "POST", `inn/bookings/${saved.id}/cancel`, {});
  await api(admin, "POST", `inn/bookings/${other.id}/cancel`, {});
  await removeRoom(admin, room.id);
  await desk.context().close();
  await admin.context().close();
});

test("Book and check in: a walk-in gets a ready room", async ({ browser }) => {
  test.slow();
  const id = unique();
  const admin = await browserFor(browser, ADMIN, 4);
  const { room } = await addTypeWithRoom(admin, id);
  const desk = await browserFor(browser, FRONT_DESK, 5);
  const from = await today(desk);

  await desk.goto("/rooms");
  await fillBooking(desk, {
    guest: `Walk ${id}`,
    from,
    to: after(from, 1),
    type: `Double ${id}`,
  });
  await form(desk).getByRole("checkbox", { name: "Check the guest in now" }).check();
  await form(desk).getByLabel("ID document").selectOption("Passport");
  await form(desk).getByLabel("ID number").fill(`EP${id}`);
  await form(desk).getByLabel("Ready room").selectOption(`Room ${id}`);
  await form(desk).getByRole("button", { name: "Book and check in" }).click();

  const saved = await openSaved(desk);
  await expect(saved.details).toContainText("In house");
  await expect(saved.details).toContainText(`Room ${id}`);
  await expect(saved.details).toContainText(`Passport EP${id}`);

  // The night is taken off, so nothing is owed and the guest can leave.
  const folio = await api<{ id: string; lines: { id: string }[] }>(
    admin,
    "GET",
    `inn/bookings/${saved.id}/folio`,
  );
  await api(admin, "POST", `inn/folios/${folio.id}/lines/${folio.lines[0]!.id}/reverse`, {
    reason: "Test",
  });
  const { version } = await api(admin, "GET", `inn/bookings/${saved.id}`);
  await api(admin, "POST", `inn/bookings/${saved.id}/check-out`, { version });
  await removeRoom(admin, room.id);
  await desk.context().close();
  await admin.context().close();
});
