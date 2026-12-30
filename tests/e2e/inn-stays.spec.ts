import { expect, type Browser, type Page } from "@playwright/test";
import { ADMIN, FRONT_DESK, type E2eAccount } from "./support/accounts.ts";
import { api } from "./support/inn-check-out.ts";
import { test } from "./support/inn-lock.ts";
import { signIn } from "./support/sign-in.ts";

/**
 * Stays at the inn (FEATURE-0610): check-in of a saved booking (task 10.1),
 * at tablet width, in the tablet project only. Each test adds a room type and
 * rooms of its own and looks only at those. A checked-in guest owes the first
 * night, so the stay is left as it is, with its room.
 */

/** 198.51.100.250 to .254 are this file's, so it uses up no other spec's sign-in limit. */
const address = (n: number) => `198.51.100.${250 + n}`;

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

/** Front desk's booking for one guest from today, for two nights. */
async function bookFromToday(
  desk: Page,
  fullName: string,
  place: { roomId: string } | { roomTypeId: string },
) {
  const { today } = await api<{ today: string }>(desk, "GET", "inn/board");
  const checkOut = new Date(`${today}T00:00:00Z`);
  checkOut.setUTCDate(checkOut.getUTCDate() + 2);
  return api(desk, "POST", "inn/bookings", {
    fullName,
    surname: "Haile",
    phone: "+251911700800",
    guests: 1,
    checkInDate: today,
    checkOutDate: checkOut.toISOString().slice(0, 10),
    ...place,
  });
}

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
  const booking = await bookFromToday(desk, `Saba ${id}`, { roomTypeId: type.id });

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

  const { rooms } = await api<{ rooms: { id: string; status: string }[] }>(
    desk,
    "GET",
    "inn/board",
  );
  expect(rooms.find((one) => one.id === room.id)?.status).toBe("occupied");
  const folio = await api<{ status: string; lines: { kind: string }[] }>(
    desk,
    "GET",
    `inn/bookings/${booking.id}/folio`,
  );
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
  const booking = await bookFromToday(desk, `Yonas ${id}`, { roomId: room.id });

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
  const rooms = await api<{ id: string; version: number }[]>(admin, "GET", "inn/rooms");
  const { version } = rooms.find((one) => one.id === room.id)!;
  await api(admin, "DELETE", `inn/rooms/${room.id}`, { version });
  await desk.context().close();
  await admin.context().close();
});
