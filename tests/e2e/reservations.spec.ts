import { expect, type Browser, type Page } from "@playwright/test";
import { ADMIN, FRONT_DESK, OTHER_WAITER, WAITER, type E2eAccount } from "./support/accounts.ts";
import { signIn } from "./support/sign-in.ts";
import { test } from "./support/tables-lock.ts";

/**
 * The Reservations list (FEATURE-0505, task 5.5), booking from it
 * (FEATURE-0502, task 2.8) and closing a booking
 * (FEATURE-0504, task 4.6) at phone and tablet width, and the reservations on the waiters' table board (task 5.6) at 375 px.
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

/**
 * 198.51.100.100 to .119 and .140 to .159 are this file's: of each twenty, the
 * first ten for the phone and the rest for the tablet. `n` is 0 to 19.
 */
const address = (n: number) =>
  `198.51.100.${(test.info().project.name === "phone" ? 100 : 110) + n + (n < 10 ? 0 : 30)}`;

/** The width waiters use the floor at. */
const PHONE = { width: 375, height: 812 };

async function browserFor(
  browser: Browser,
  account: Pick<E2eAccount, "email" | "password">,
  n: number,
  viewport = test.info().project.use.viewport ?? null,
): Promise<Page> {
  const { baseURL, isMobile, hasTouch } = test.info().project.use;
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

/** The same, `minutes` from now. */
const startsIn = (minutes: number) => startedAgo(-minutes);

const PHONE_NUMBER = "+251911700800";

/**
 * Books a guest. One who was due a few minutes ago is in Today at any hour:
 * just after midnight too, since a booking still running stays there. The
 * table board has everyone due within 3 hours, whatever the date.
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

/** Closes a guest's booking from the list, and waits for the sheet to be gone. */
async function closeAs(page: Page, guestName: string, choice: "Cancelled" | "No-show") {
  await row(page, guestName)
    .getByRole("button", { name: `Close ${guestName}` })
    .click();
  const sheet = page.getByRole("dialog", { name: "Close this reservation?" });
  await expect(sheet).toContainText(guestName);
  await sheet.getByText(choice, { exact: true }).click();
  if (choice === "Cancelled") {
    await sheet.getByLabel("Note (optional)").fill("Called to cancel");
  }
  await sheet.getByRole("button", { name: "Close reservation" }).click();
  await expect(sheet).toBeHidden();
}

test("Guest cancels: front desk closes the booking, and the table is free for that time", async ({
  browser,
}) => {
  const id = unique();
  const admin = await browserFor(browser, ADMIN, 8);
  const section = await api(admin, "POST", "venue/sections", { name: `Lounge ${id}` });
  const table = await api(admin, "POST", "venue/tables", {
    sectionId: section.id,
    label: `C-${id.slice(-6)}`,
    seats: 4,
  });
  const start = startedAgo(5);
  await book(admin, `Saba ${id}`, start, { tableId: table.id });

  const desk = await browserFor(browser, FRONT_DESK, 9);
  await desk.getByRole("navigation", { name: "Screens" }).getByText("Reservations").click();
  await expect(row(desk, `Saba ${id}`)).toContainText("Booked");
  // Nothing is wider than the screen.
  expect(
    await desk.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);

  await closeAs(desk, `Saba ${id}`, "Cancelled");
  await expect(desk.getByText(`Saba ${id}: cancelled.`)).toBeVisible();
  await expect(row(desk, `Saba ${id}`)).toContainText("Cancelled");
  await expect(row(desk, `Saba ${id}`).getByRole("button")).toHaveCount(0);

  // The same table at the same time, which two bookings can't have.
  const next = await book(admin, `Rahel ${id}`, start, { tableId: table.id });
  await api(admin, "POST", `reservations/${next.id}/cancel`, {});
  await desk.context().close();
  await admin.context().close();
});

test("Guest does not come: a no-show once the start has passed, and not before", async ({
  browser,
}) => {
  const id = unique();
  const admin = await browserFor(browser, ADMIN, 10);
  const section = await api(admin, "POST", "venue/sections", { name: `Lounge ${id}` });
  const table = await api(admin, "POST", "venue/tables", {
    sectionId: section.id,
    label: `N-${id.slice(-6)}`,
    seats: 4,
  });
  // The API needs only that the start has passed, and books none that began over 30 minutes ago.
  const start = startedAgo(5);
  await book(admin, `Saba ${id}`, start, { tableId: table.id });

  const desk = await browserFor(browser, FRONT_DESK, 11);
  await desk.getByRole("navigation", { name: "Screens" }).getByText("Reservations").click();
  await closeAs(desk, `Saba ${id}`, "No-show");
  await expect(desk.getByText(`Saba ${id}: marked a no-show.`)).toBeVisible();
  await expect(row(desk, `Saba ${id}`)).toContainText("No-show");

  // The table is free for that time.
  const again = await book(admin, `Rahel ${id}`, start, { tableId: table.id });
  await api(admin, "POST", `reservations/${again.id}/cancel`, {});

  // One still to come is refused in the API's words, and stays booked. After
  // 21:00 it may start tomorrow, which "Coming up" has instead of Today.
  const later = startsIn(180);
  const early = await book(admin, `Early ${id}`, later, { tableId: table.id });
  const view = later.date === startsIn(0).date ? "Today" : "Coming up";
  await desk.getByRole("button", { name: new RegExp(`^${view}`) }).click();
  const booked = desk
    .getByRole("list", { name: view })
    .getByRole("listitem")
    .filter({ hasText: `Early ${id}` });
  await booked.getByRole("button", { name: `Close Early ${id}` }).click();
  const sheet = desk.getByRole("dialog", { name: "Close this reservation?" });
  await sheet.getByText("No-show", { exact: true }).click();
  await sheet.getByRole("button", { name: "Close reservation" }).click();
  await expect(sheet.getByRole("alert")).toContainText("only once its start time has passed");
  await sheet.getByRole("button", { name: "Keep it" }).click();
  await expect(sheet).toBeHidden();
  await expect(booked).toContainText("Booked");

  await api(admin, "POST", `reservations/${early.id}/cancel`, {});
  await desk.context().close();
  await admin.context().close();
});

/** The next Friday after today at the venue: always in "Coming up". */
function nextFriday(): string {
  for (let days = 1; ; days += 1) {
    const { date } = startsIn(days * 24 * 60);
    if (new Date(`${date}T00:00:00Z`).getUTCDay() === 5) return date;
  }
}

interface Guest {
  name: string;
  guests: number;
  time: string;
  hours: string;
  /** As the list of places has it: "V1, seats 6". */
  place: string;
}

/** Opens "New reservation" from the list's "Coming up" and fills it in for next Friday. */
async function fillInNew(page: Page, { name, guests, time, hours, place }: Guest) {
  await page.goto("/reservations");
  const view = page.getByRole("button", { name: /^Coming up/ });
  // The page answers taps once its counts are there.
  await expect(view).toContainText(/\d/);
  await view.click();
  await page.getByRole("button", { name: "New reservation" }).click();
  const sheet = page.getByRole("dialog", { name: "New reservation" });
  await sheet.getByLabel("Guest name", { exact: true }).fill(name);
  await sheet.getByLabel("Phone", { exact: true }).fill("0911 700 800");
  await sheet.getByLabel("Date", { exact: true }).fill(nextFriday());
  await sheet.getByLabel("Start time", { exact: true }).fill(time);
  await sheet.getByLabel("Length", { exact: true }).selectOption({ label: hours });
  await sheet.getByLabel("Guests", { exact: true }).fill(String(guests));
  await sheet.getByLabel("Section or table", { exact: true }).selectOption({ label: place });
  // Nothing is wider than the sheet.
  expect(await sheet.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  return sheet;
}

const comingUp = (page: Page, guestName: string) =>
  page
    .getByRole("list", { name: "Coming up" })
    .getByRole("listitem")
    .filter({ hasText: guestName });

interface Saved {
  id: string;
  guestName: string;
  startsAt: string;
  endsAt: string;
  status: string;
  overCapacityOk: boolean;
}

/** What the API has for a test's guests from tomorrow on. */
const savedFor = async (page: Page, id: string) =>
  (
    await api<{ reservations: Saved[] }>(page, "GET", "reservations?view=upcoming")
  ).reservations.filter(({ guestName }) => guestName.includes(id));

// The spec's scenario names front desk, who can't read the list of tables yet,
// so the form is not offered to them (ARCH-007 §15). A waiter books here; change
// it to front desk once they can.
test("Book a VIP table: Friday 21:00 for 3 hours, until Saturday 00:00", async ({ browser }) => {
  const id = unique();
  const label = `V-${id.slice(-6)}`;
  const admin = await browserFor(browser, ADMIN, 16);
  const section = await api(admin, "POST", "venue/sections", { name: `VIP ${id}` });
  await api(admin, "POST", "venue/tables", { sectionId: section.id, label, seats: 6 });

  const waiter = await browserFor(browser, WAITER, 17);
  const sheet = await fillInNew(waiter, {
    name: `Saba ${id}`,
    guests: 6,
    time: "21:00",
    hours: "3 h",
    place: `${label}, seats 6`,
  });
  await expect(sheet.getByText("Until 00:00 the next day.")).toBeVisible();
  await sheet.getByRole("button", { name: "Save reservation" }).click();
  await expect(sheet).toHaveCount(0);

  await expect(waiter.getByText(`Booked Saba ${id}: ${label}, Fri `)).toBeVisible();
  await expect(comingUp(waiter, `Saba ${id}`)).toContainText("21:00");
  await expect(comingUp(waiter, `Saba ${id}`)).toContainText("6 guests");
  await expect(comingUp(waiter, `Saba ${id}`)).toContainText(label);
  await expect(comingUp(waiter, `Saba ${id}`)).toContainText("Booked");

  const friday = nextFriday();
  const saved = await savedFor(admin, id);
  expect(saved).toMatchObject([
    {
      status: "booked",
      // Addis Ababa is three hours ahead all year.
      startsAt: `${friday}T18:00:00.000Z`,
      endsAt: `${friday}T21:00:00.000Z`,
    },
  ]);
  await api(admin, "POST", `reservations/${saved[0]!.id}/cancel`, {});
  await waiter.context().close();
  await admin.context().close();
});

test("Overlapping booking: refused with the clash, and no way to save it anyway", async ({
  browser,
}) => {
  const id = unique();
  const label = `V-${id.slice(-6)}`;
  const admin = await browserFor(browser, ADMIN, 18);
  const section = await api(admin, "POST", "venue/sections", { name: `VIP ${id}` });
  const table = await api(admin, "POST", "venue/tables", {
    sectionId: section.id,
    label,
    seats: 6,
  });
  const saba = await api(admin, "POST", "reservations", {
    guestName: `Saba ${id}`,
    phone: PHONE_NUMBER,
    partySize: 6,
    date: nextFriday(),
    time: "21:00",
    minutes: 180,
    tableId: table.id,
  });

  const sheet = await fillInNew(admin, {
    name: `Rahel ${id}`,
    guests: 4,
    time: "23:00",
    hours: "2 h",
    place: `${label}, seats 6`,
  });
  await sheet.getByRole("button", { name: "Save reservation" }).click();
  await expect(sheet.getByRole("alert")).toContainText(
    `${label} is booked for Saba ${id} from 21:00 to 00:00`,
  );
  await expect(sheet.getByRole("button", { name: "Save anyway" })).toHaveCount(0);
  await expect(sheet.getByLabel("Guest name", { exact: true })).toHaveValue(`Rahel ${id}`);
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await expect(sheet).toHaveCount(0);

  await expect(comingUp(admin, id)).toHaveCount(1);
  expect((await savedFor(admin, id)).map((one) => one.id)).toEqual([saba.id]);
  await api(admin, "POST", `reservations/${saba.id}/cancel`, {});
  await admin.context().close();
});

test("Too many guests: a warning that staff confirm to save", async ({ browser }) => {
  const id = unique();
  const label = `L-${id.slice(-6)}`;
  const admin = await browserFor(browser, ADMIN, 19);
  const section = await api(admin, "POST", "venue/sections", { name: `Lounge ${id}` });
  await api(admin, "POST", "venue/tables", { sectionId: section.id, label, seats: 4 });

  const sheet = await fillInNew(admin, {
    name: `Saba ${id}`,
    guests: 6,
    time: "20:00",
    hours: "2 h",
    place: `${label}, seats 4`,
  });
  await sheet.getByRole("button", { name: "Save reservation" }).click();
  await expect(sheet.getByText(`${label} seats 4. Book it for 6 anyway?`)).toBeVisible();
  expect(await savedFor(admin, id)).toEqual([]);

  await sheet.getByRole("button", { name: "Save anyway" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(comingUp(admin, `Saba ${id}`)).toContainText("6 guests");
  const saved = await savedFor(admin, id);
  expect(saved).toMatchObject([{ status: "booked", overCapacityOk: true }]);
  await api(admin, "POST", `reservations/${saved[0]!.id}/cancel`, {});
  await admin.context().close();
});

/** A section on the table board, and one of its tables. */
const boardSection = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const boardTile = (page: Page, section: string, label: string) =>
  boardSection(page, section).getByRole("listitem").filter({ hasText: label });

/** Opens the floor and waits until its live-update stream is open. */
async function openFloorListening(page: Page) {
  const listening = page.waitForResponse(
    (response) => response.url().includes("/api/realtime/stream") && response.ok(),
  );
  await page.goto("/floor");
  await expect(page.getByRole("heading", { level: 2, name: "Tables" })).toBeVisible();
  await listening;
}

test("Table booked tonight: the board shows who is expected, live", async ({ browser }) => {
  const id = unique();
  const lounge = `Lounge ${id}`;
  const [mine, locked] = [`M-${id.slice(-6)}`, `O-${id.slice(-6)}`];
  const admin = await browserFor(browser, ADMIN, 4);
  const section = await api(admin, "POST", "venue/sections", { name: lounge });
  const staff = await api<{ id: string; email: string }[]>(admin, "GET", "staff");
  const tableFor = async (label: string, account: E2eAccount) => {
    const table = await api(admin, "POST", "venue/tables", {
      sectionId: section.id,
      label,
      seats: 4,
    });
    await api(admin, "PUT", `venue/tables/${table.id}/waiter`, {
      waiterId: staff.find(({ email }) => email === account.email)!.id,
      version: table.version,
    });
    return table.id;
  };
  // As in the spec: an hour and a half ahead.
  const start = startsIn(90);
  const saba = await book(admin, `Saba ${id}`, start, { tableId: await tableFor(mine, WAITER) });
  const others = [
    await book(admin, `Rahel ${id}`, start, { tableId: await tableFor(locked, OTHER_WAITER) }),
    await book(admin, `First ${id}`, start, { sectionId: section.id }),
  ];

  const waiter = await browserFor(browser, WAITER, 5, PHONE);
  await openFloorListening(waiter);
  await expect(boardTile(waiter, lounge, mine)).toContainText(`Reserved ${start.time}`);
  await expect(boardTile(waiter, lounge, mine)).toContainText(`Saba ${id}, 4 guests`);
  await expect(boardTile(waiter, lounge, locked)).toContainText("Locked");
  await expect(boardTile(waiter, lounge, locked)).toContainText(`Reserved ${start.time}`);
  await expect(boardTile(waiter, lounge, locked)).toContainText(`Rahel ${id}, 4 guests`);
  await expect(boardSection(waiter, lounge)).toContainText(`1 booking at ${start.time}`);
  // Nothing is wider than the screen.
  expect(
    await waiter.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);

  // Others book and cancel: the frame's listener brings it here, with no reload.
  others.push(await book(admin, `Second ${id}`, start, { sectionId: section.id }));
  await expect(boardSection(waiter, lounge)).toContainText(`2 bookings at ${start.time}`, {
    timeout: 3_000,
  });
  await api(admin, "POST", `reservations/${saba.id}/cancel`, {});
  await expect(boardTile(waiter, lounge, mine)).not.toContainText("Reserved", { timeout: 3_000 });
  await expect(boardTile(waiter, lounge, locked)).toContainText("Reserved");

  for (const { id: reservation } of others) {
    await api(admin, "POST", `reservations/${reservation}/cancel`, {});
  }
  await waiter.context().close();
  await admin.context().close();
});

interface FlagTarget {
  targetType: "user" | "role";
  subjectId: string;
  value: boolean;
}

interface StoredFlag {
  enabled: boolean;
  defaultValue: boolean;
  startsAt: string | null;
  endsAt: string | null;
  targets: FlagTarget[];
  version: number;
}

/** Switches the lounge off for one person, or takes that back. Everyone else keeps it. */
async function setLoungeOffFor(admin: Page, userId: string, off: boolean) {
  const flags = await api<{ key: string; deploymentDefault: boolean; stored: StoredFlag | null }[]>(
    admin,
    "GET",
    "feature-flags",
  );
  const { stored, deploymentDefault } = flags.find(({ key }) => key === "lounge")!;
  const targets = (stored?.targets ?? []).filter(({ subjectId }) => subjectId !== userId);
  if (off) targets.push({ targetType: "user", subjectId: userId, value: false });
  await api(admin, "PUT", "feature-flags/lounge", {
    enabled: stored?.enabled ?? true,
    defaultValue: stored?.defaultValue ?? deploymentDefault,
    startsAt: stored?.startsAt ?? null,
    endsAt: stored?.endsAt ?? null,
    targets,
    version: stored?.version ?? null,
  });
}

test("Lounge off: no Reservations screen, no answers and no badges", async ({ browser }) => {
  test.skip(test.info().project.name !== "phone", "One project only: it changes a flag's targets");
  // Two people sign in, and one chooses a password: longer than one test gets.
  test.slow();
  const id = unique();
  const lounge = `Lounge ${id}`;
  const label = `F-${id.slice(-6)}`;
  const admin = await browserFor(browser, ADMIN, 6);
  const section = await api(admin, "POST", "venue/sections", { name: lounge });
  const table = await api(admin, "POST", "venue/tables", {
    sectionId: section.id,
    label,
    seats: 4,
  });
  const start = startsIn(90);
  const booked = [
    await book(admin, `Saba ${id}`, start, { tableId: table.id }),
    await book(admin, `Rahel ${id}`, start, { sectionId: section.id }),
  ];

  // Off for a waiter of this test's own, since other specs use the lounge meanwhile.
  const account = { email: `lounge-off-${id}@e2e.flamingo.test`, password: "e2e first password" };
  const person = await api(admin, "POST", "staff", {
    name: `Lounge Off ${id}`,
    email: account.email,
    role: "waiter",
    temporaryPassword: account.password,
  });
  try {
    await setLoungeOffFor(admin, person.id, true);

    const waiter = await browserFor(browser, account, 7, PHONE);
    // From before the floor first opens.
    const asked: string[] = [];
    waiter.on("request", (request) => {
      if (request.url().includes("/api/v1/reservations")) asked.push(request.url());
    });
    await expect(waiter).toHaveURL(/\/change-password$/);
    const chosen = "e2e chosen password";
    await waiter.getByLabel("Current password").fill(account.password);
    await waiter.getByLabel("New password", { exact: true }).fill(chosen);
    await waiter.getByLabel("Confirm new password").fill(chosen);
    await waiter.getByRole("button", { name: "Change password" }).click();
    await expect(waiter).toHaveURL(/\/floor$/);

    await openFloorListening(waiter);
    await expect(boardTile(waiter, lounge, label)).toContainText("Free");
    // Everyone else still sees it booked.
    const upcoming = await api<{ tables: { tableId: string }[] }>(
      admin,
      "GET",
      "reservations/upcoming",
    );
    expect(upcoming.tables.map(({ tableId }) => tableId)).toContain(table.id);

    // A signal refetches the board; what it brings comes with no reservations.
    await api(admin, "PATCH", `venue/tables/${table.id}`, {
      label: `${label}b`,
      sectionId: section.id,
      seats: 4,
      version: table.version,
    });
    await expect(boardTile(waiter, lounge, `${label}b`)).toBeVisible();
    await expect(waiter.getByText(/^Reserved /)).toHaveCount(0);
    await expect(boardSection(waiter, lounge)).not.toContainText("booking");
    expect(asked).toEqual([]);

    // The screen is gone, from the navigation and by address, and the API refuses.
    const screens = waiter.getByRole("navigation", { name: "Screens" });
    await expect(screens.getByText("Floor")).toBeVisible();
    await expect(screens.getByText("Reservations")).toHaveCount(0);
    await waiter.goto("/reservations");
    await expect(waiter).toHaveURL(/\/floor$/);
    for (const path of ["reservations", "reservations/upcoming"]) {
      expect((await waiter.request.get(`/api/v1/${path}`)).status()).toBe(403);
    }
    await waiter.context().close();
  } finally {
    await setLoungeOffFor(admin, person.id, false);
    // So that "Share evenly" gives them no tables.
    await api(admin, "POST", `staff/${person.id}/deactivate`);
    for (const { id: reservation } of booked) {
      await api(admin, "POST", `reservations/${reservation}/cancel`, {});
    }
  }
  await admin.context().close();
});
