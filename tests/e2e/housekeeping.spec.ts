import { expect, type Browser, type Page } from "@playwright/test";
import { ADMIN, FRONT_DESK, HOUSEKEEPING, type E2eAccount } from "./support/accounts.ts";
import { test } from "./support/inn-lock.ts";
import { signIn } from "./support/sign-in.ts";

/**
 * The housekeeping board (FEATURE-0607, task 7.5) at 375 px, in the phone
 * project only. Each test sets up its own room type and rooms as admin,
 * through the API, and looks only at those: other tests leave rooms on the
 * board. Each browser signs in from its own address, so these use up no other
 * spec's sign-in limit: 198.51.100.200 to .209 are this file's.
 */
test.skip(({ viewport }) => viewport === null || viewport.width > 375, "At phone width only");

// `feature-flags.spec.ts` switches the inn off for a while.
test.beforeEach(({ innHeld }) => innHeld);

/** Nine digits: a room number has at most ten characters, so a test adds one more. */
const unique = () =>
  String(Date.now() % 1e6).padStart(6, "0") + String(Math.floor(Math.random() * 900) + 100);

async function phoneFor(browser: Browser, account: E2eAccount, address: string): Promise<Page> {
  const { baseURL, viewport, isMobile, hasTouch } = test.info().project.use;
  const context = await browser.newContext({
    baseURL,
    viewport,
    isMobile,
    hasTouch,
    extraHTTPHeaders: { "x-forwarded-for": address },
  });
  const page = await context.newPage();
  await signIn(page, account);
  return page;
}

/** Calls the API as the signed-in person: the answer's status, and its data or error. */
async function send<T>(page: Page, method: string, path: string, body?: object) {
  return page.evaluate(
    async ([verb, url, json]) => {
      const response = await fetch(url, {
        method: verb,
        headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
        ...(json === null ? {} : { body: json }),
      });
      const answer = (await response.json()) as { data?: unknown; error?: unknown };
      return { status: response.status, ...answer } as never;
    },
    [method, `/api/v1/${path}`, body ? JSON.stringify(body) : null] as const,
  ) as Promise<{ status: number; data: T; error?: { details?: { reason?: string } } }>;
}

/** The same, for a call that has to go through. */
async function api<T = Saved>(page: Page, method: string, path: string, body?: object): Promise<T> {
  const { status, data, error } = await send<T>(page, method, path, body);
  expect(status, `${method} ${path}: ${JSON.stringify(error)}`).toBeLessThan(300);
  return data;
}

interface Saved {
  id: string;
  version: number;
}
interface Room extends Saved {
  number: string;
}

const addType = (admin: Page, name: string) =>
  api(admin, "POST", "inn/room-types", { name, maxGuests: 2, nightlyRate: 350_000 });

/** A new room is ready. */
const addRoom = (admin: Page, number: string, roomTypeId: string) =>
  api<Room>(admin, "POST", "inn/rooms", { number, floor: 1, roomTypeId });

/** A room that needs cleaning: out of order, then fixed (EPIC-06/D20). */
async function addDirtyRoom(admin: Page, number: string, roomTypeId: string) {
  const room = await addRoom(admin, number, roomTypeId);
  const broken = await api<Room>(admin, "POST", `inn/rooms/${room.id}/status`, {
    to: "out_of_order",
    note: "Setting up",
    version: room.version,
  });
  return api<Room>(admin, "POST", `inn/rooms/${room.id}/status`, {
    to: "dirty",
    version: broken.version,
  });
}

/** Tonight's stay by the venue's own date, for a room or for any room of a type. */
async function stayTonight(
  page: Page,
  guest: string,
  place: { roomId: string } | { roomTypeId: string },
) {
  const { today } = await api<{ today: string }>(page, "GET", "inn/housekeeping");
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000);
  return {
    fullName: `Yonas ${guest}`,
    surname: guest,
    phone: "+251911700900",
    guests: 1,
    checkInDate: today,
    checkOutDate: tomorrow.toISOString().slice(0, 10),
    ...place,
  };
}

/** Removes a room with the version it has now. */
async function removeRoom(admin: Page, id: string) {
  const rooms = await api<Room[]>(admin, "GET", "inn/rooms");
  const { version } = rooms.find((room) => room.id === id)!;
  await api(admin, "DELETE", `inn/rooms/${id}`, { version });
}

const group = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const card = (page: Page, groupName: string, number: string) =>
  group(page, groupName).getByRole("article", { name: `Room ${number}`, exact: true });

test("Room cleaned: housekeeping marks it ready, and front desk checks a guest in", async ({
  browser,
}) => {
  const id = unique();
  const admin = await phoneFor(browser, ADMIN, "198.51.100.200");
  const type = await addType(admin, `Deluxe ${id}`);
  const room = await addDirtyRoom(admin, id, type.id);

  // The role's first screen.
  const maid = await phoneFor(browser, HOUSEKEEPING, "198.51.100.201");
  await expect(maid).toHaveURL(/\/housekeeping$/);
  await expect(maid.getByRole("heading", { level: 1, name: "Room status" })).toBeVisible();
  await expect(card(maid, "Needs cleaning", id)).toContainText(`Deluxe ${id}, floor 1`);
  // Nothing is wider than the screen.
  expect(
    await maid.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);

  await maid.getByRole("button", { name: `Start cleaning ${id}`, exact: true }).click();
  await expect(card(maid, "Cleaning", id)).toContainText("Started by Lily");
  await maid.getByRole("button", { name: `Room is clean ${id}`, exact: true }).click();
  await expect(card(maid, "Clean and ready", id)).toContainText("Cleaned by Lily");
  await expect(card(maid, "Cleaning", id)).toHaveCount(0);

  const desk = await phoneFor(browser, FRONT_DESK, "198.51.100.202");
  const stay = await stayTonight(desk, "Kebede", { roomId: room.id });
  const booking = await api(desk, "POST", "inn/bookings", stay);
  await api(desk, "POST", `inn/bookings/${booking.id}/check-in`, {
    roomId: room.id,
    idDocumentType: "passport",
    idNumber: "EP1234567",
    version: booking.version,
  });

  // The frame's listener brings it here, with no reload. The first connection
  // may still be under way, and reads the board again itself.
  await expect(card(maid, "Occupied", id)).toBeVisible({ timeout: 10_000 });
  await expect(card(maid, "Occupied", id).getByRole("button")).toHaveCount(0);
  // The guest's name, phone and ID are on file by now, and housekeeping is sent none of them.
  const answer = JSON.stringify(await api<object>(maid, "GET", "inn/housekeeping"));
  expect(answer).toContain(id);
  for (const contact of ["Kebede", "+251911700900", "EP1234567"]) {
    expect(answer).not.toContain(contact);
  }
  // The room stays: a guest is in it, so the API would not remove it.
  await desk.context().close();
  await maid.context().close();
  await admin.context().close();
});

test("Broken shower: the room can't be booked, and its note shows until it is fixed", async ({
  browser,
}) => {
  const id = unique();
  const admin = await phoneFor(browser, ADMIN, "198.51.100.203");
  const type = await addType(admin, `Twin ${id}`);
  const room = await addRoom(admin, id, type.id);

  const maid = await phoneFor(browser, HOUSEKEEPING, "198.51.100.204");
  await card(maid, "Clean and ready", id)
    .getByRole("button", { name: `Report a problem ${id}`, exact: true })
    .click();
  const sheet = maid.getByRole("dialog", { name: `Report a problem, room ${id}` });
  await sheet.getByText("Plumbing", { exact: true }).click();
  await sheet.getByLabel("Details").fill("Shower leaking");
  await sheet.getByRole("button", { name: "Mark out of order" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(card(maid, "Out of order", id)).toContainText("Plumbing: Shower leaking");

  // Front desk's room board has the note, and the room can't be booked.
  const desk = await phoneFor(browser, FRONT_DESK, "198.51.100.205");
  const board = await api<object>(desk, "GET", "inn/board");
  expect(JSON.stringify(board)).toContain("Plumbing: Shower leaking");
  const stay = await stayTonight(desk, "Kebede", { roomId: room.id });
  const refused = await send(desk, "POST", "inn/bookings", stay);
  expect(refused.status).toBe(409);
  expect(refused.error?.details?.reason).toBe("room_out_of_order");

  await maid.getByRole("button", { name: `Fixed, back in service ${id}`, exact: true }).click();
  await expect(card(maid, "Needs cleaning", id)).toBeVisible();
  await expect(card(maid, "Needs cleaning", id)).not.toContainText("Shower leaking");
  const booking = await api(desk, "POST", "inn/bookings", stay);

  await api(desk, "POST", `inn/bookings/${booking.id}/cancel`, {});
  await removeRoom(admin, room.id);
  await desk.context().close();
  await maid.context().close();
  await admin.context().close();
});

test("Arrival in a dirty room: it is listed first and marked, and arrivals with no room are counted", async ({
  browser,
}) => {
  const id = unique();
  const admin = await phoneFor(browser, ADMIN, "198.51.100.206");
  const type = await addType(admin, `Suite ${id}`);
  // By number alone, the room with no arrival would come first.
  const other = await addDirtyRoom(admin, `${id}1`, type.id);
  const arriving = await addDirtyRoom(admin, `${id}2`, type.id);
  const bookings = [
    await api(
      admin,
      "POST",
      "inn/bookings",
      await stayTonight(admin, "Kebede", { roomId: arriving.id }),
    ),
    await api(
      admin,
      "POST",
      "inn/bookings",
      await stayTonight(admin, "Tadesse", { roomTypeId: type.id }),
    ),
  ];

  const maid = await phoneFor(browser, HOUSEKEEPING, "198.51.100.207");
  await expect(card(maid, "Needs cleaning", arriving.number)).toContainText("Arrival today");
  await expect(card(maid, "Needs cleaning", other.number)).toBeVisible();
  await expect(card(maid, "Needs cleaning", other.number)).not.toContainText("Arrival today");
  // Of this test's own two, whatever else is on the board.
  const mine = group(maid, "Needs cleaning").getByRole("article").filter({ hasText: id });
  await expect(mine).toHaveCount(2);
  await expect(mine.first()).toContainText(`Room ${arriving.number}`);
  await expect(maid.getByText(`1 Suite ${id} arrival waiting for a room`)).toBeVisible();
  // Housekeeping is told of no guest.
  await expect(maid.getByText("Kebede")).toHaveCount(0);

  for (const booking of bookings) await api(admin, "POST", `inn/bookings/${booking.id}/cancel`, {});
  await removeRoom(admin, arriving.id);
  await removeRoom(admin, other.id);
  await maid.context().close();
  await admin.context().close();
});
