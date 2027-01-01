import { expect, type Browser, type Page } from "@playwright/test";
import { ADMIN, FRONT_DESK, type E2eAccount } from "./support/accounts.ts";
import { api, withLateCheckOut } from "./support/inn-check-out.ts";
import { signIn } from "./support/sign-in.ts";

/**
 * Stays at the inn (FEATURE-0610): check-in of a saved booking (task 10.1),
 * and "Change departure or move" (task 10.2), and the night that a new
 * check-out time charges (FEATURE-0614, task 14.2), at tablet width, in the
 * tablet project only. Each test adds a room type and
 * rooms of its own and looks only at those. A checked-in guest owes the first
 * night, so the stay is left as it is, with its room.
 */

/**
 * 198.51.100.250 to .254 are this file's, so it uses up no other spec's
 * sign-in limit. Each serves at most two tests, well under it.
 */
const address = (n: number) => `198.51.100.${250 + n}`;

/** Its `adminBefore2359` lets a stay from yesterday be booked, and puts the venue's times back. */
const test = withLateCheckOut((browser) => browserFor(browser, ADMIN, 4));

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

const addType = (admin: Page, name: string) =>
  api(admin, "POST", "inn/room-types", { name, maxGuests: 2, nightlyRate: 350_000 });

/** A new room is ready. */
const addRoom = (admin: Page, number: string, roomTypeId: string) =>
  api(admin, "POST", "inn/rooms", { number, floor: 1, roomTypeId });

/** Takes a room through `steps`, each from the version it has by then. */
async function changeRoom(
  admin: Page,
  id: string,
  steps: readonly ("out_of_order" | "dirty" | "cleaning" | "ready")[],
) {
  const rooms = await api<{ id: string; version: number }[]>(admin, "GET", "inn/rooms");
  let { version } = rooms.find((room) => room.id === id)!;
  for (const to of steps) {
    ({ version } = await api(admin, "POST", `inn/rooms/${id}/status`, {
      to,
      version,
      ...(to === "out_of_order" && { note: "Setting up" }),
    }));
  }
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

/** Front desk's booking for one guest, from today for two nights unless said otherwise. */
async function book(
  desk: Page,
  fullName: string,
  place: { roomId: string } | { roomTypeId: string },
  { from = 0, nights = 2 } = {},
) {
  const start = after(await today(desk), from);
  return api(desk, "POST", "inn/bookings", {
    fullName,
    surname: "Haile",
    phone: "+251911700800",
    guests: 1,
    checkInDate: start,
    checkOutDate: after(start, nights),
    ...place,
  });
}

const statusOf = async (desk: Page, roomId: string) =>
  (await api<{ rooms: { id: string; status: string }[] }>(desk, "GET", "inn/board")).rooms.find(
    ({ id }) => id === roomId,
  )?.status;

const folioOf = (desk: Page, bookingId: string) =>
  api<{ id: string; status: string; lines: { id: string; kind: string }[] }>(
    desk,
    "GET",
    `inn/bookings/${bookingId}/folio`,
  );

const sheet = (page: Page) => page.getByRole("dialog", { name: "Check in" });

/** The booking's page once its guest is in: the sheet is gone, and nobody is left to check in. */
async function expectInHouse(page: Page, room: string) {
  await expect(sheet(page)).toHaveCount(0);
  const details = page.getByRole("region", { name: "Booking", exact: true });
  await expect(details).toContainText("In house");
  await expect(details).toContainText(`Room ${room}`);
  await expect(page.getByRole("button", { name: "Check in", exact: true })).toHaveCount(0);
}

test("Check in by room type: the room is occupied and the folio has the first night", async ({
  browser,
}) => {
  test.slow();
  const id = unique();
  const admin = await browserFor(browser, ADMIN, 0);
  const type = await addType(admin, `Double ${id}`);
  const room = await addRoom(admin, id, type.id);
  const desk = await browserFor(browser, FRONT_DESK, 1);
  const booking = await book(desk, `Saba ${id}`, { roomTypeId: type.id });

  await desk.goto(`/bookings/${booking.id}`);
  await desk.getByRole("button", { name: "Check in", exact: true }).click();
  await expect(sheet(desk)).toContainText(`Saba ${id}, Any Double ${id}`);
  await sheet(desk).getByLabel("Ready room").selectOption(`Room ${id}`);
  // Nothing is wider than the screen.
  expect(
    await desk.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);

  // Without the ID nothing is sent (spec "Check in without an ID").
  await sheet(desk).getByRole("button", { name: "Check in", exact: true }).click();
  await expect(sheet(desk).getByText("Enter the ID number")).toBeVisible();
  await sheet(desk).getByLabel("ID document").selectOption("Passport");
  await sheet(desk).getByLabel("ID number").fill(`EP${id}`);
  await sheet(desk).getByRole("button", { name: "Check in", exact: true }).click();

  await expectInHouse(desk, id);
  await expect(desk.getByText(`Checked Saba ${id} in to room ${id}.`)).toBeVisible();
  await expect(desk.getByRole("region", { name: "Booking", exact: true })).toContainText(
    `Passport EP${id}`,
  );

  expect(await statusOf(desk, room.id)).toBe("occupied");
  const folio = await folioOf(desk, booking.id);
  expect(folio.status).toBe("open");
  expect(folio.lines.map(({ kind }) => kind)).toEqual(["night"]);

  await desk.context().close();
  await admin.context().close();
});

test("Room not ready: the booked room is refused, and another ready room is offered", async ({
  browser,
}) => {
  test.slow();
  const id = unique();
  const [booked, other] = [`${id}A`, `${id}B`];
  const admin = await browserFor(browser, ADMIN, 2);
  const type = await addType(admin, `Double ${id}`);
  const room = await addRoom(admin, booked, type.id);
  await addRoom(admin, other, type.id);
  await changeRoom(admin, room.id, ["out_of_order", "dirty"]);
  const desk = await browserFor(browser, FRONT_DESK, 3);
  const booking = await book(desk, `Yonas ${id}`, { roomId: room.id });

  await desk.goto(`/bookings/${booking.id}`);
  await desk.getByRole("button", { name: "Check in", exact: true }).click();
  const readyRoom = sheet(desk).getByLabel("Ready room");
  const notice = sheet(desk).getByText("Room is not ready.");
  await expect(notice).toBeVisible();
  await expect(sheet(desk)).toContainText(`Room ${booked} needs cleaning.`);
  await expect(readyRoom).toHaveValue("");
  await sheet(desk).getByLabel("ID document").selectOption("National ID");
  await sheet(desk).getByLabel("ID number").fill(`ID${id}`);

  // The API refuses it too, whatever the screen offers.
  await expect(
    api(desk, "POST", `inn/bookings/${booking.id}/check-in`, {
      roomId: room.id,
      idDocumentType: "national_id",
      idNumber: `ID${id}`,
      version: booking.version,
    }),
  ).rejects.toThrow(/Room is not ready/);

  // Once it is cleaned it is chosen, without a reload, and what was typed stays.
  await changeRoom(admin, room.id, ["cleaning", "ready"]);
  await expect(readyRoom).toHaveValue(room.id);
  await expect(notice).toHaveCount(0);
  await expect(sheet(desk).getByLabel("ID number")).toHaveValue(`ID${id}`);

  await changeRoom(admin, room.id, ["out_of_order"]);
  await expect(sheet(desk)).toContainText(`Room ${booked} is out of order: Setting up.`);
  await readyRoom.selectOption(`Room ${other}`);
  await expect(notice).toHaveCount(0);
  await sheet(desk).getByRole("button", { name: "Check in", exact: true }).click();
  await expectInHouse(desk, other);
  await expect(desk.getByText(`Checked Yonas ${id} in to room ${other}.`)).toBeVisible();

  // The booked room is free of the stay, so it can go.
  await removeRoom(admin, room.id);
  await desk.context().close();
  await admin.context().close();
});

/** A guest who is in `roomId` from today. */
async function checkedIn(desk: Page, fullName: string, roomId: string, nights: number) {
  const booking = await book(desk, fullName, { roomId }, { nights });
  await api(desk, "POST", `inn/bookings/${booking.id}/check-in`, {
    roomId,
    idDocumentType: "passport",
    idNumber: "EP1",
    version: booking.version,
  });
  return booking;
}

/** Opens "Change departure or move" on the booking's page. */
async function openChange(desk: Page, bookingId: string) {
  await desk.goto(`/bookings/${bookingId}`);
  await desk.getByRole("button", { name: "Change departure or move" }).click();
  const dialog = desk.getByRole("dialog", { name: "Change departure or move" });
  await expect(dialog.getByLabel("Check-out")).toBeVisible();
  return dialog;
}

test("Room booked after the stay: the longer stay is refused, and a room move is offered", async ({
  browser,
}) => {
  test.slow();
  const id = unique();
  const [own, other] = [`${id}A`, `${id}B`];
  const admin = await browserFor(browser, ADMIN, 0);
  const type = await addType(admin, `Double ${id}`);
  const room = await addRoom(admin, own, type.id);
  const free = await addRoom(admin, other, type.id);
  const desk = await browserFor(browser, FRONT_DESK, 1);
  const booking = await checkedIn(desk, `Yonas ${id}`, room.id, 1);
  const next = await book(desk, `Next ${id}`, { roomId: room.id }, { from: 1, nights: 1 });
  const longer = after(await today(desk), 2);

  const dialog = await openChange(desk, booking.id);
  await dialog.getByLabel("Check-out").fill(longer);
  await dialog.getByRole("button", { name: "Save departure" }).click();
  await expect(dialog).toContainText(`Room ${own} is booked for Next ${id}`);
  await dialog
    .getByRole("button", { name: `Move to room ${other}, Double ${id}`, exact: true })
    .click();
  await expect(dialog.getByLabel("Room", { exact: true })).toHaveValue(free.id);
  await expect(dialog.getByLabel("Check-out")).toHaveValue(longer);
  // Nothing is wider than the screen.
  expect(
    await desk.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
  await dialog.getByRole("button", { name: "Move guest" }).click();

  await expect(dialog).toHaveCount(0);
  await expect(desk.getByText(`Moved Yonas ${id} to room ${other}, until`)).toBeVisible();
  const details = desk.getByRole("region", { name: "Booking", exact: true });
  await expect(details).toContainText(`Room ${other}`);
  await expect(details).toContainText("2 nights");
  expect(await statusOf(desk, room.id)).toBe("dirty");

  await api(desk, "POST", `inn/bookings/${next.id}/cancel`, {});
  await removeRoom(admin, room.id);
  await desk.context().close();
  await admin.context().close();
});

test("Guest moves: the new room is occupied, the old one is dirty and the folio is unchanged", async ({
  browser,
}) => {
  test.slow();
  const id = unique();
  const [own, other] = [`${id}A`, `${id}B`];
  const admin = await browserFor(browser, ADMIN, 2);
  const twin = await addType(admin, `Twin ${id}`);
  const deluxe = await addType(admin, `Deluxe ${id}`);
  const room = await addRoom(admin, own, twin.id);
  const free = await addRoom(admin, other, deluxe.id);
  const desk = await browserFor(browser, FRONT_DESK, 3);
  const booking = await checkedIn(desk, `Saba ${id}`, room.id, 2);
  const before = await folioOf(desk, booking.id);

  const dialog = await openChange(desk, booking.id);
  await dialog.getByLabel("Room", { exact: true }).selectOption(`Room ${other}, Deluxe ${id}`);
  await dialog.getByRole("radio", { name: `Keep the Twin ${id} rate` }).check();
  await dialog.getByLabel("Reason (optional)").fill("Noise");
  await dialog.getByRole("button", { name: "Move guest" }).click();

  await expect(dialog).toHaveCount(0);
  await expect(
    desk.getByText(`Moved Saba ${id} to room ${other}. Room ${own} needs cleaning.`),
  ).toBeVisible();
  await expect(desk.getByRole("region", { name: "Booking", exact: true })).toContainText(
    `Room ${other}, booked as Twin ${id}`,
  );
  expect(await statusOf(desk, free.id)).toBe("occupied");
  expect(await statusOf(desk, room.id)).toBe("dirty");
  const now = await folioOf(desk, booking.id);
  expect(now.id).toBe(before.id);
  expect(now.lines.map((line) => line.id)).toEqual(before.lines.map((line) => line.id));

  await removeRoom(admin, room.id);
  await desk.context().close();
  await admin.context().close();
});

test("Admin changes the times: the next night is charged from the new check-out time, and the change is recorded", async ({
  browser,
  adminBefore2359: admin,
}) => {
  test.slow();
  const id = unique();
  const type = await addType(admin, `Double ${id}`);
  const room = await addRoom(admin, id, type.id);
  const desk = await browserFor(browser, FRONT_DESK, 4);
  const now = await today(desk);
  const booking = await book(desk, `Saba ${id}`, { roomId: room.id }, { from: -1, nights: 2 });
  await api(desk, "POST", `inn/bookings/${booking.id}/check-in`, {
    roomId: room.id,
    idDocumentType: "passport",
    idNumber: "EP1",
    version: booking.version,
  });

  /** A check-out charges the nights that are due first, then is refused for what is owed (D13). */
  const refusedCheckOut = async () => {
    const { version } = await api(desk, "GET", `inn/bookings/${booking.id}`);
    await expect(
      api(desk, "POST", `inn/bookings/${booking.id}/check-out`, { version }),
    ).rejects.toThrow(/balance_due/);
  };
  // Check-out is by 23:59, so tonight has not begun: only last night is charged.
  await refusedCheckOut();
  expect((await folioOf(desk, booking.id)).lines).toHaveLength(1);

  // The test can't wait for 12:00, so the new time is one that has passed at any hour.
  await admin.goto("/admin/rooms");
  const times = admin.getByRole("form", { name: "Check-in and check-out times" });
  await expect(times.getByLabel("Check-out by")).toHaveValue("23:59");
  await times.getByLabel("Check-out by").fill("00:00");
  await times.getByRole("button", { name: "Save times" }).click();
  await expect(times.getByText("Saved", { exact: true })).toBeVisible();

  await refusedCheckOut();
  await desk.goto(`/bookings/${booking.id}`);
  const folio = desk.getByRole("region", { name: "Folio" });
  await expect(folio.getByRole("listitem")).toHaveCount(2);
  await expect(folio.getByRole("listitem").nth(1)).toContainText(
    new RegExp(`Night of ${new Date(`${now}T00:00:00Z`).getUTCDate()} `),
  );
  await expect(folio).toContainText("Balance due 7,000.00 ETB");
  await desk.goto("/rooms");
  await expect(desk.getByText("check-out by 00:00")).toBeVisible();

  // The newest change of the inn's times: this test holds the inn, so it is its own.
  const { entries } = await api<{ entries: { id: string; action: string }[] }>(
    admin,
    "GET",
    `audit?from=${after(now, -1)}&to=${after(now, 1)}&entityType=settings&entityId=inn`,
  );
  expect(entries[0]!.action).toBe("settings.inn-changed");
  expect(await api<object>(admin, "GET", `audit/${entries[0]!.id}`)).toMatchObject({
    before: { checkOutTime: "23:59" },
    after: { checkOutTime: "00:00" },
  });

  await desk.context().close();
});
