import { expect, type Browser, type Page } from "@playwright/test";
import { ADMIN, FRONT_DESK, type E2eAccount } from "./support/accounts.ts";
import { api, withLateCheckOut } from "./support/inn-check-out.ts";
import { signIn } from "./support/sign-in.ts";

/**
 * The inn's booking form (FEATURE-0609, task 9.1), and "Cancel or no-show" on
 * a booking (task 9.2), at tablet width, in the tablet project only. Each test adds a room type of its own with one room,
 * looks only at that type and its guest, and removes what the API lets it: a
 * room type can't be removed in v1.
 */

/** 198.51.100.230 to .239 are this file's, so it uses up no other spec's sign-in limit. */
const address = (n: number) => `198.51.100.${230 + n}`;

/** Its `adminBefore2359` lets a stay from yesterday be booked. */
const test = withLateCheckOut((browser) => browserFor(browser, ADMIN, 8));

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

/** Front desk's booking of any room of the type for one guest. */
const book = (desk: Page, fullName: string, from: string, to: string, roomTypeId: string) =>
  api(desk, "POST", "inn/bookings", {
    fullName,
    surname: "Haile",
    phone: "+251911700800",
    guests: 1,
    checkInDate: from,
    checkOutDate: to,
    roomTypeId,
  });

/** How many rooms of the type are free on each night of `[from, to)`. */
async function freeNights(desk: Page, roomTypeId: string, from: string, to: string) {
  const { types } = await api<{ types: { nights: { free: number }[] }[] }>(
    desk,
    "GET",
    `inn/availability?from=${from}&to=${to}&roomTypeId=${roomTypeId}`,
  );
  return types[0]!.nights.map(({ free }) => free);
}

const closing = (page: Page) => page.getByRole("dialog", { name: "Cancel or no-show" });

/** The booking's page after it ended: nothing left to do with it. */
async function expectClosed(page: Page, status: string) {
  await expect(closing(page)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Booking", exact: true })).toContainText(status);
  await expect(page.getByRole("button", { name: "Cancel or no-show" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Change", exact: true })).toHaveCount(0);
}

test("Guest cancels: the booking shows cancelled, its nights are free and the note is recorded", async ({
  browser,
}) => {
  test.slow();
  const id = unique();
  const admin = await browserFor(browser, ADMIN, 6);
  const { type, room } = await addTypeWithRoom(admin, id);
  const desk = await browserFor(browser, FRONT_DESK, 7);
  const now = await today(desk);
  const [from, to] = [after(now, 7), after(now, 9)];
  const booking = await book(desk, `Saba ${id}`, from, to, type.id);
  expect(await freeNights(desk, type.id, from, to)).toEqual([0, 0]);

  await desk.goto(`/bookings/${booking.id}`);
  await desk.getByRole("button", { name: "Cancel or no-show" }).click();
  await expect(closing(desk)).toContainText(`Saba ${id}, Any Double ${id}`);

  // A week early, nobody can have failed to arrive.
  await closing(desk).getByText("No-show", { exact: true }).click();
  await closing(desk).getByRole("button", { name: "Close booking" }).click();
  await expect(closing(desk).getByRole("alert")).toContainText("may still arrive today");

  await closing(desk).getByText("Cancelled", { exact: true }).click();
  await closing(desk).getByLabel("Note (optional)").fill("Changed plans");
  await closing(desk).getByRole("button", { name: "Close booking" }).click();
  await expectClosed(desk, "Cancelled");
  expect(await freeNights(desk, type.id, from, to)).toEqual([1, 1]);

  // The note is in the activity log only.
  const { entries } = await api<{ entries: { id: string; action: string }[] }>(
    admin,
    "GET",
    `audit?from=${after(now, -1)}&to=${after(now, 1)}&entityType=booking&entityId=${booking.id}`,
  );
  const cancelled = entries.find(({ action }) => action === "booking.cancelled")!;
  const entry = await api<{ after: unknown }>(admin, "GET", `audit/${cancelled.id}`);
  expect(entry.after).toMatchObject({ note: "Changed plans" });

  await removeRoom(admin, room.id);
  await desk.context().close();
  await admin.context().close();
});

test("Guest never arrives: yesterday's booking shows no-show, and its night is free", async ({
  browser,
  adminBefore2359: admin,
}) => {
  test.slow();
  const id = unique();
  const { type, room } = await addTypeWithRoom(admin, id);
  const desk = await browserFor(browser, FRONT_DESK, 9);
  const now = await today(desk);
  const yesterday = after(now, -1);
  const booking = await book(desk, `Late ${id}`, yesterday, now, type.id);
  expect(await freeNights(desk, type.id, yesterday, now)).toEqual([0]);

  await desk.goto(`/bookings/${booking.id}`);
  await desk.getByRole("button", { name: "Cancel or no-show" }).click();
  await closing(desk).getByText("No-show", { exact: true }).click();
  await closing(desk).getByRole("button", { name: "Close booking" }).click();
  await expectClosed(desk, "No-show");
  expect(await freeNights(desk, type.id, yesterday, now)).toEqual([1]);

  await removeRoom(admin, room.id);
  await desk.context().close();
});
