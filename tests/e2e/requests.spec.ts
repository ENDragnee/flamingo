import { expect, mergeTests, type Browser, type Page } from "@playwright/test";
import { ADMIN, FRONT_DESK } from "./support/accounts.ts";
import { api } from "./support/inn-check-out.ts";
import { test as inn } from "./support/inn-lock.ts";
import { signIn } from "./support/sign-in.ts";
import { SITE_ROOM } from "./support/site-room.ts";
import { test as withTables } from "./support/tables-lock.ts";

/**
 * Front desk's list of the website's requests (FEATURE-0810, task 10.1), and
 * deciding one (task 10.2), at 768 px and 375 px. It runs in the desktop project only
 * (`playwright.config.ts`) and sets the sizes itself, because one address may
 * send only 10 requests an hour. The switch for requests is venue-wide, so
 * each test holds the inn (`support/inn-lock.ts`). `public-site.spec.ts` sends
 * requests too: a test looks only for its own, by a phone number of its own,
 * and declines them at the end, since each open one is a notice on front
 * desk's and admin's screens. "Date passed" and "Load more" are component
 * tests: no guest can ask for a past date.
 */
const test = mergeTests(withTables, inn);

/**
 * For a test that adds a table, which no other spec may be sharing out
 * meanwhile. The tables are taken before the inn, as everywhere: an automatic
 * fixture is ready before the hooks below ask for the inn.
 */
const testWithTables = test.extend<{ tablesFirst: void }>({
  tablesFirst: [
    async ({ tablesHeld: _tablesHeld }, use) => use(),
    { auto: true, timeout: 180_000 },
  ],
});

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

/**
 * Sends requests as the guest, without the form. A token younger than 3
 * seconds is a bot's: its request would be answered the same and never saved.
 */
async function sender() {
  const token = await guest.request.get("/api/public/requests/token");
  expect(token.status()).toBe(200);
  const { data } = (await token.json()) as { data: { token: string } };
  await guest.waitForTimeout(3_500);
  return async (kind: "room" | "lounge", fields: object) => {
    const answer = await guest.request.post(`/api/public/requests/${kind}`, {
      data: { phone, formToken: data.token, ...fields },
    });
    expect(answer.status()).toBe(201);
  };
}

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

  const send = await sender();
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

// ── Deciding (task 10.2) ──────────────────────────────────────────────────

/**
 * The addresses of the tests below, for everyone in them. Each test has its
 * own and each retry another, so none is used more than three times: at most 9
 * sign-ins of the 10 a minute, and 3 requests of the 10 an hour.
 */
const DECIDING = [136, 137, 138, 139, 167, 168, 169];

/** Front desk, admin and a guest, for the `n`th test here. `openPage` adds the retry itself. */
async function startDeciding(browser: Browser, n: number) {
  const { retry } = test.info();
  const address = DECIDING[(n + 5 * retry) % DECIDING.length]! - retry;
  await start(browser, address);
  other = await openPage(browser, address);
  await signIn(other, ADMIN);
  await desk.setViewportSize(SIZES[0]!);
}

/** Admin, who may decide requests as well. */
let other: Page | undefined;

/** What a test adds to the inn and the lounge; `afterEach` removes it, whatever became of the test. */
let bookings: string[] = [];
let roomId: string | null = null;

test.beforeEach(() => {
  other = undefined;
  bookings = [];
  roomId = null;
});

test.afterEach(async ({ innHeld: _innHeld }) => {
  if (!other) return;
  try {
    // Those made through a request are found by its phone.
    const upcoming = await bookingsOfMine();
    for (const id of new Set([...bookings, ...upcoming.map((one) => one.id)])) {
      await api(other, "POST", `inn/bookings/${id}/cancel`, {});
    }
    for (const { id, status } of await reservationsOfMine()) {
      if (status === "booked") await api(other, "POST", `reservations/${id}/cancel`, {});
    }
    if (roomId) {
      const rooms = await api<{ id: string; version: number }[]>(other, "GET", "inn/rooms");
      const { version } = rooms.find((room) => room.id === roomId)!;
      await api(other, "DELETE", `inn/rooms/${roomId}`, { version });
    }
  } finally {
    await other.context().close();
  }
});

/** The coming bookings with this test's phone, however it was typed: its last nine digits. */
const bookingsOfMine = async () =>
  (
    await api<{ bookings: { id: string; guestName: string }[] }>(
      other!,
      "GET",
      `inn/bookings?view=upcoming&q=${phone.slice(-9)}`,
    )
  ).bookings;

interface Reserved {
  id: string;
  phone?: string;
  status: string;
  partySize: number;
  startsAt: string;
  section: { id: string };
  table: { id: string } | null;
}

/** The coming reservations with this test's phone, which admin may see. */
const reservationsOfMine = async () =>
  (
    await api<{ reservations: Reserved[] }>(other!, "GET", "reservations?view=upcoming")
  ).reservations.filter((one) => one.phone === phone);

/** A section of the test's own. It stays, as the other specs' do. */
async function addSection() {
  const name = `Terrace ${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const { id } = await api(other!, "POST", "venue/sections", { name });
  return { id, name };
}

/** A room type of the test's own, for two guests, with one ready room. A type can't be removed. */
async function addType() {
  const number = String(Date.now() % 1e6) + String(Math.floor(Math.random() * 900) + 100);
  const name = `Double ${number}`;
  const { id } = await api(other!, "POST", "inn/room-types", {
    name,
    maxGuests: 2,
    nightlyRate: 350_000,
  });
  roomId = (await api(other!, "POST", "inn/rooms", { number, floor: 1, roomTypeId: id })).id;
  return { id, name };
}

/** A booking made by hand, as on the phone. */
async function bookByHand(
  roomTypeId: string,
  { fullName, by, from, to }: { fullName: string; by: string; from: string; to: string },
) {
  const { id } = await api(other!, "POST", "inn/bookings", {
    fullName,
    surname: "Haile",
    phone: by,
    guests: 1,
    checkInDate: from,
    checkOutDate: to,
    roomTypeId,
  });
  bookings.push(id);
  return id;
}

const sheet = (name: string, page = desk) => page.getByRole("dialog", { name });
/** Opens one of the actions on this test's only card. */
async function openStep(name: string) {
  await cards().first().getByRole("button", { name }).click();
  await expect(sheet(name)).toBeVisible();
}

/** This test's card on the list of decided requests, which the test opens. */
async function decidedCard(view: "Confirmed" | "Declined") {
  await chip(new RegExp(`^${view}$`)).click();
  const card = desk
    .getByRole("list", { name: `${view} requests` })
    .getByRole("listitem")
    .filter({ hasText: phone });
  await expect(card).toHaveCount(1);
  return card;
}

test("Confirm a room request: the pre-filled booking is saved and the request links to it", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  await startDeciding(browser, 0);
  const type = await addType();
  const send = await sender();
  const [checkInDate, checkOutDate] = [venueDate(40), venueDate(42)];
  await send("room", {
    guestName: "Confirm Me",
    guests: 2,
    checkInDate,
    checkOutDate,
    roomTypeId: type.id,
    note: "Arriving late",
  });

  await desk.goto("/requests");
  await expect(cards()).toHaveCount(1);
  const form = sheet("Make booking");
  for (const size of [SIZES[1]!, SIZES[0]!]) {
    await desk.setViewportSize(size);
    await openStep("Make booking");
    await expect(form.getByLabel("Guest name")).toHaveValue("Confirm Me");
    await expect(form.getByLabel("Surname")).toHaveValue("Me");
    await expect(form.getByLabel("Phone")).toHaveValue(phone);
    await expect(form.getByLabel("Check-in", { exact: true })).toHaveValue(checkInDate);
    await expect(form.getByLabel("Check-out", { exact: true })).toHaveValue(checkOutDate);
    await expect(form.getByLabel("Guests", { exact: true })).toHaveValue("2");
    await expect(form.getByLabel("Note (optional)")).toHaveValue("Arriving late");
    const chosen = form.getByRole("radio", { name: type.name });
    await expect(chosen).toBeChecked();
    await expect(chosen).toHaveAccessibleName(/1 room free/);
    await expectNoSidewaysScrolling(desk);
    // Closed without saving, the request stays as it was.
    if (size !== SIZES[0]) {
      await form.getByRole("button", { name: "Cancel" }).click();
      await expect(form).toHaveCount(0);
      await expect(cards()).toHaveCount(1);
    }
  }
  await form.getByRole("button", { name: "Save booking" }).click();
  await expect(form).toHaveCount(0);
  await expect(desk.getByText(/^Confirm Me's request is confirmed: /)).toBeVisible();
  await expect(cards()).toHaveCount(0);

  const card = await decidedCard("Confirmed");
  await expect(card).toContainText(`Confirmed by ${FRONT_DESK.name}`);
  await card.getByRole("link", { name: /^Confirm Me, / }).click();
  await expect(desk).toHaveURL(/\/bookings\/[0-9a-f-]{36}$/);
  const details = desk.getByRole("region", { name: "Booking", exact: true });
  await expect(details).toContainText("Confirm Me");
  await expect(details).toContainText(`Any ${type.name}`);
  await expect(details).toContainText("2 nights");
});

test("Booking refused: the full night is named, nothing is booked and the request stays open", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  await startDeciding(browser, 1);
  const type = await addType();
  const send = await sender();
  const [from, lastNight, to] = [venueDate(40), venueDate(41), venueDate(42)];
  await send("room", {
    guestName: "Refuse Me",
    guests: 2,
    checkInDate: from,
    checkOutDate: to,
    roomTypeId: type.id,
  });

  await desk.goto("/requests");
  await openStep("Make booking");
  const form = sheet("Make booking");
  await expect(form.getByRole("radio", { name: type.name })).toHaveAccessibleName(/1 room free/);
  // Meanwhile the type's only room goes to someone else, on the second night.
  await bookByHand(type.id, {
    fullName: "Was Faster",
    by: "+251911700800",
    from: lastNight,
    to,
  });
  await form.getByRole("button", { name: "Save booking" }).click();
  const day = new Date(`${lastNight}T00:00:00Z`).getUTCDate();
  await expect(form.getByRole("alert")).toContainText(
    new RegExp(`Every ${type.name} is booked on ${day} \\w+$`),
  );
  await expect(form.getByLabel("Guest name")).toHaveValue("Refuse Me");
  expect(await bookingsOfMine()).toEqual([]);

  await form.getByRole("button", { name: "Cancel" }).click();
  await expect(form).toHaveCount(0);
  await expect(cards()).toHaveCount(1);
});

// The spec's scenario names front desk, who can't read the list of tables yet
// (ARCH-007 §26), so admin chooses the table here. Change it once they can.
testWithTables(
  "Confirm a lounge request: the pre-filled reservation is saved at a table and named",
  async ({ browser }) => {
    testWithTables.setTimeout(90_000);
    await startDeciding(browser, 5);
    const admin = other!;
    const section = await addSection();
    const label = `V-${section.name.slice(-6)}`;
    const table = await api(admin, "POST", "venue/tables", {
      sectionId: section.id,
      label,
      seats: 6,
    });
    const send = await sender();
    const date = venueDate(7);
    await send("lounge", {
      guestName: "Reserve Me",
      partySize: 6,
      date,
      time: "20:00",
      sectionId: section.id,
      note: "Birthday",
    });

    const mine = admin
      .getByRole("list", { name: "Open requests" })
      .getByRole("listitem")
      .filter({ hasText: phone });
    const form = sheet("Make reservation", admin);
    for (const size of [SIZES[1]!, SIZES[0]!]) {
      await admin.setViewportSize(size);
      await admin.goto("/requests");
      await expect(mine).toHaveCount(1);
      await mine.getByRole("button", { name: "Make reservation" }).click();
      await expect(form.getByLabel("Guest name")).toHaveValue("Reserve Me");
      await expect(form.getByLabel("Phone")).toHaveValue(phone);
      await expect(form.getByLabel("Date")).toHaveValue(date);
      await expect(form.getByLabel("Start time")).toHaveValue("20:00");
      await expect(form.getByLabel("Guests", { exact: true })).toHaveValue("6");
      await expect(form.getByLabel("Note (optional)")).toHaveValue("Birthday");
      await expect(form.getByLabel("Section or table")).toHaveValue(`section:${section.id}`);
      await expectNoSidewaysScrolling(admin);
    }
    await form.getByLabel("Section or table").selectOption({ label: `${label}, seats 6` });
    await form.getByRole("button", { name: "Save reservation" }).click();
    await expect(form).toHaveCount(0);
    await expect(
      admin.getByText(/^Reserve Me's request is confirmed: Reserve Me, .* 20:00\.$/),
    ).toBeVisible();
    await expect(mine).toHaveCount(0);

    // Addis Ababa is three hours ahead all year.
    expect(await reservationsOfMine()).toMatchObject([
      {
        status: "booked",
        partySize: 6,
        startsAt: `${date}T17:00:00.000Z`,
        table: { id: table.id },
      },
    ]);
    await desk.goto("/requests");
    const card = await decidedCard("Confirmed");
    await expect(card).toContainText(`Confirmed by ${ADMIN.name}`);
    await expect(card).toContainText(/Reservation: Reserve Me, .* 20:00/);
  },
);

test("Confirm a lounge request: front desk saves it for the section the guest chose", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  await startDeciding(browser, 6);
  // With no tables it always looks full, which front desk confirms (EPIC-05/D6).
  const section = await addSection();
  const send = await sender();
  await send("lounge", {
    guestName: "Any Table",
    partySize: 2,
    date: venueDate(7),
    time: "20:00",
    sectionId: section.id,
  });

  await desk.setViewportSize(SIZES[1]!);
  await desk.goto("/requests");
  await expect(cards()).toHaveCount(1);
  await openStep("Make reservation");
  const form = sheet("Make reservation");
  await expect(form.getByText(`Any table in ${section.name}`)).toBeVisible();
  await expect(form.getByLabel("Section or table")).toHaveCount(0);
  await form.getByRole("button", { name: "Save reservation" }).click();
  await expect(form.getByText(`${section.name} looks full then`)).toBeVisible();
  await expect(form.getByLabel("Guest name")).toHaveValue("Any Table");
  expect(await reservationsOfMine()).toEqual([]);
  await expectNoSidewaysScrolling(desk);

  await form.getByRole("button", { name: "Save anyway" }).click();
  await expect(form).toHaveCount(0);
  await expect(desk.getByText(/^Any Table's request is confirmed: Any Table, /)).toBeVisible();
  await expect(cards()).toHaveCount(0);
  expect(await reservationsOfMine()).toMatchObject([
    { status: "booked", section: { id: section.id }, table: null },
  ]);
  const card = await decidedCard("Confirmed");
  await expect(card).toContainText(`Confirmed by ${FRONT_DESK.name}`);
  await expect(card).toContainText(/Reservation: Any Table, /);
});

test("Link a booking made by hand: the request links to it and no second one is made", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  await startDeciding(browser, 2);
  const type = await addType();
  const send = await sender();
  const [from, to] = [venueDate(40), venueDate(42)];
  await send("room", { guestName: "Link Me", guests: 1, checkInDate: from, checkOutDate: to });
  // Typed as people say it here; the request has it as +251….
  const typed = phone.replace("+251", "0");
  const id = await bookByHand(type.id, { fullName: "Made By Hand", by: typed, from, to });

  await desk.goto("/requests");
  await expect(cards()).toHaveCount(1);
  await openStep("Link a booking already made");
  const form = sheet("Link a booking already made");
  await expect(form.getByLabel("Search by name, phone or room number")).toHaveValue(typed);
  await form.getByRole("radio", { name: /Made By Hand/ }).check();
  await expectNoSidewaysScrolling(desk);
  await form.getByRole("button", { name: "Link booking" }).click();
  await expect(form).toHaveCount(0);
  await expect(cards()).toHaveCount(0);

  const card = await decidedCard("Confirmed");
  await expect(card.getByRole("link", { name: /^Made By Hand, / })).toHaveAttribute(
    "href",
    `/bookings/${id}`,
  );
  expect((await bookingsOfMine()).map((one) => one.id)).toEqual([id]);
});

test("Decline without reason: refused until there is one, then the request is declined", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  await startDeciding(browser, 3);
  const send = await sender();
  await send("lounge", {
    guestName: "Decline Me",
    partySize: 2,
    date: venueDate(7),
    time: "20:00",
  });

  await desk.setViewportSize(SIZES[1]!);
  await desk.goto("/requests");
  await expect(cards()).toHaveCount(1);
  // The guest chose no section, and front desk can't choose a table, so the card says what to do.
  await expect(cards().first()).toContainText("Ask an admin to make the reservation");
  await expect(cards().first().getByRole("button")).toHaveText([
    "Link a reservation already made",
    "Decline",
  ]);
  await openStep("Decline");
  const form = sheet("Decline");
  await form.getByRole("button", { name: "Decline request" }).click();
  await expect(form.getByText("Enter a reason for declining")).toBeVisible();
  await form.getByText("Other", { exact: true }).click();
  await form.getByRole("button", { name: "Decline request" }).click();
  await expect(form.getByLabel("Reason", { exact: true })).toHaveAccessibleDescription(
    "Enter a reason for declining",
  );
  await expectNoSidewaysScrolling(desk);
  await form.getByLabel("Reason", { exact: true }).fill("Closed for a wedding");
  await form.getByRole("button", { name: "Decline request" }).click();
  await expect(form).toHaveCount(0);
  await expect(desk.getByText("Decline Me's request is declined.")).toBeVisible();
  await expect(cards()).toHaveCount(0);

  const card = await decidedCard("Declined");
  await expect(card).toContainText(`Declined by ${FRONT_DESK.name}`);
  await expect(card).toContainText("Reason: Closed for a wedding");
});

test("Request decided elsewhere: an open sheet says so, and the notice goes", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  await startDeciding(browser, 4);
  const type = await addType();
  const send = await sender();
  const [from, to] = [venueDate(40), venueDate(42)];
  await send("room", { guestName: "Both Want Me", guests: 1, checkInDate: from, checkOutDate: to });
  const bookingId = await bookByHand(type.id, {
    fullName: "Both Want Me",
    by: phone,
    from,
    to,
  });
  /** Front desk's notices about this request. */
  const notices = async () => {
    const all = await api<{ title: string }[]>(desk, "GET", "notifications");
    return all.filter(({ title }) => title.includes("Both Want Me")).length;
  };

  await desk.goto("/requests");
  await expect(cards()).toHaveCount(1);
  expect(await notices()).toBe(1);
  await openStep("Decline");
  const form = sheet("Decline");
  await form.getByText("Other", { exact: true }).click();
  await form.getByLabel("Reason", { exact: true }).fill("Half a reason");

  // Admin confirms it in the other browser.
  const { requests } = await api<{ requests: { id: string; phone: string; version: number }[] }>(
    other!,
    "GET",
    "requests?view=open",
  );
  const { id, version } = requests.find((request) => request.phone === phone)!;
  await api(other!, "POST", `requests/${id}/booking`, { version, bookingId });

  await expect(form.getByText(/^This request was decided meanwhile\./)).toContainText(
    `Confirmed by ${ADMIN.name}`,
    { timeout: 5_000 },
  );
  await expect(form.getByRole("button", { name: "Decline request" })).toHaveCount(0);
  await form.getByRole("button", { name: "Close" }).click();
  await expect(form).toHaveCount(0);
  await expect(cards()).toHaveCount(0, { timeout: 5_000 });
  expect(await notices()).toBe(0);
  const card = await decidedCard("Confirmed");
  await expect(card).toContainText(`Confirmed by ${ADMIN.name}`);
});
