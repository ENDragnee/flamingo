import { expect, type Page } from "@playwright/test";
import { ADMIN } from "./support/accounts.ts";
import { api } from "./support/inn-check-out.ts";
import { test } from "./support/inn-lock.ts";
import { signIn } from "./support/sign-in.ts";

/**
 * Admin's rooms screen (FEATURE-0602, task 2.6) at desktop width, in the
 * desktop project only (`playwright.config.ts`). Each test adds its own room
 * type, which can't be removed in v1, and removes the rooms it adds. The
 * check-in and check-out times are venue-wide: `inn-stays.spec.ts` changes them
 * while it holds the inn. Its sign-ins come from their own address, so they do not use up the
 * desktop project's sign-in limit (ARCH-006 §2).
 */
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.190" } });

// `feature-flags.spec.ts` switches the inn off for a while.
test.beforeEach(({ innHeld }) => innHeld);

/** Nine digits: a room number has at most ten characters. */
const unique = () => String(Date.now() % 1e6) + String(Math.floor(Math.random() * 900) + 100);

const roomTypes = (page: Page) => page.getByRole("table", { name: "Room types" });
const rooms = (page: Page) => page.getByRole("table", { name: "Rooms", exact: true });
const editRoom = (page: Page, number: string) =>
  page.getByRole("button", { name: `Edit room ${number}`, exact: true });

/** Adds a room type for 2 guests at 3,500 ETB, from admin's own navigation. */
async function addType(page: Page, name: string) {
  await signIn(page, ADMIN);
  await page
    .getByRole("navigation", { name: "Screens" })
    .getByRole("link", { name: "Rooms and rates" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Rooms and rates" })).toBeVisible();
  await page.getByRole("button", { name: "Add room type" }).click();
  const add = page.getByRole("region", { name: "Add a room type" });
  await add.getByLabel("Name").fill(name);
  await add.getByLabel("Most guests").fill("2");
  await add.getByLabel("Rate per night (ETB)").fill("3,500");
  await add.getByRole("button", { name: "Add room type" }).click();
  await expect(add.getByText(`Added ${name}.`)).toBeVisible();
}

/** Opens "Add a room" and adds one on floor 1; the form stays open. */
async function addRoom(page: Page, number: string, type: string) {
  await page.getByRole("button", { name: "Add room", exact: true }).click();
  const add = page.getByRole("region", { name: "Add a room", exact: true });
  await add.getByLabel("Room number").fill(number);
  await add.getByLabel("Floor").fill("1");
  await add.getByLabel("Room type").selectOption(type);
  await add.getByRole("button", { name: "Add room" }).click();
  await expect(add.getByText(`Added room ${number}.`)).toBeVisible();
  return add;
}

async function removeRoom(page: Page, number: string) {
  await editRoom(page, number).click();
  const edit = page.getByRole("region", { name: `Edit room ${number}`, exact: true });
  await edit.getByRole("button", { name: "Remove", exact: true }).click();
  await edit.getByRole("button", { name: `Remove room ${number}` }).click();
  await expect(edit).toHaveCount(0);
  await expect(editRoom(page, number)).toHaveCount(0);
}

test("Add a room type: it is listed with its rate, and a room can have it", async ({ page }) => {
  const id = unique();
  const type = `Deluxe Double ${id}`;
  await addType(page, type);
  const row = roomTypes(page).getByRole("row").filter({ hasText: type });
  await expect(row).toContainText("3,500.00 ETB");

  await addRoom(page, id, type);
  const room = rooms(page).getByRole("row").filter({ hasText: id });
  await expect(room).toContainText(type);
  await expect(room).toContainText("Ready");

  // Read again from the server.
  await page.reload();
  await expect(room).toContainText(type);
  await removeRoom(page, id);
});

test("Duplicate room number: the room is not created, and the number is named", async ({
  page,
}) => {
  const id = unique();
  const type = `Twin ${id}`;
  await addType(page, type);
  const add = await addRoom(page, id, type);

  await add.getByLabel("Room number").fill(id);
  await add.getByRole("button", { name: "Add room" }).click();
  await expect(add.getByLabel("Room number")).toHaveAccessibleDescription(
    "Another room has this number",
  );
  await page.reload();
  await expect(editRoom(page, id)).toHaveCount(1);
  await removeRoom(page, id);
});

/** The room board's tile for exactly this number. */
const tile = (page: Page, number: string) =>
  page
    .getByRole("list", { name: "Rooms", exact: true })
    .getByRole("listitem")
    .filter({ has: page.getByText(number, { exact: true }) });

/** Opens "New booking" on the room board, for the type called `type`. */
async function newBooking(page: Page, type: string) {
  await page.getByRole("button", { name: "New booking" }).click();
  const form = page.getByRole("dialog", { name: "New booking" });
  await form.getByRole("radio", { name: type }).check();
  return form;
}

test("Add a room, then Remove a free room: it is on the room board as ready and can be booked, until it is removed", async ({
  page,
}) => {
  test.slow();
  const id = unique();
  const type = `Standard ${id}`;
  await addType(page, type);
  await addRoom(page, id, type);

  await page.goto("/rooms");
  await expect(tile(page, id)).toContainText("Vacant");
  await expect(tile(page, id)).toContainText("Ready");
  const form = await newBooking(page, type);
  await form.getByLabel("Guest name").fill(`Saba ${id}`);
  await form.getByLabel("Phone").fill("0911 700 800");
  await form.getByLabel("Room", { exact: true }).selectOption(`Room ${id}, Ready`);
  await form.getByRole("button", { name: "Save booking" }).click();
  await expect(form).toHaveCount(0);
  await expect(tile(page, id)).toContainText(`Arriving: Saba ${id}`);

  await page.getByRole("link", { name: "Open the booking" }).click();
  await expect(page).toHaveURL(/\/bookings\/[0-9a-f-]{36}$/);
  const booking = page.url().split("/").at(-1)!;
  await expect(page.getByRole("region", { name: "Booking", exact: true })).toContainText(
    `Room ${id}`,
  );
  await api(page, "POST", `inn/bookings/${booking}/cancel`, {});

  await page.goto("/admin/rooms");
  await removeRoom(page, id);
  await page.goto("/rooms");
  // The board is read, and the type has no room left to book.
  await expect(page.getByRole("list", { name: "Room colours" })).toBeVisible();
  await expect(tile(page, id)).toHaveCount(0);
  const again = await newBooking(page, type);
  await expect(again.getByRole("radio", { name: type })).toHaveAccessibleName(
    /No rooms in service/,
  );
  await expect(again.getByRole("option", { name: `Room ${id}` })).toHaveCount(0);
});
