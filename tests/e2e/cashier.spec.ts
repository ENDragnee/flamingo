import {
  expect,
  mergeTests,
  type Browser,
  type Locator,
  type Page,
  type Request,
} from "@playwright/test";
import {
  ADMIN,
  BARTENDER,
  CASHIER,
  FRONT_DESK,
  KITCHEN,
  OTHER_WAITER,
  WAITER,
  type E2eAccount,
} from "./support/accounts.ts";
import { test as inn } from "./support/inn-lock.ts";
import { signIn } from "./support/sign-in.ts";
import { test as stock } from "./support/stock-lock.ts";
import { test as tables } from "./support/tables-lock.ts";

/** A feature flag as admin reads it, as far as this spec changes it. */
interface Flag {
  key: string;
  deploymentDefault: boolean;
  stored: {
    enabled: boolean;
    defaultValue: boolean;
    startsAt: string | null;
    endsAt: string | null;
    targets: { targetType: "user" | "role"; subjectId: string; value: boolean }[];
    version: number;
  } | null;
}

type FlagSettings = Omit<NonNullable<Flag["stored"]>, "version">;

const flagNow = async (admin: Page, key: string) =>
  (await read<Flag[]>(admin, "feature-flags")).find((flag) => flag.key === key)!;

const settingsOf = ({ deploymentDefault, stored }: Flag): FlagSettings => ({
  enabled: stored?.enabled ?? true,
  defaultValue: stored?.defaultValue ?? deploymentDefault,
  startsAt: stored?.startsAt ?? null,
  endsAt: stored?.endsAt ?? null,
  targets: stored?.targets ?? [],
});

/** Saves a flag, as admin, over the version it has now. */
async function saveFlag(admin: Page, key: string, settings: FlagSettings) {
  const { stored } = await flagNow(admin, key);
  const body = { ...settings, version: stored?.version ?? null };
  await send(admin, `feature-flags/${key}`, body, "PUT");
}

/**
 * Lends a flag to one test: `lend` gets a function that sets it, as admin, on
 * at all times but for what it is told. The flag is put back as it was after
 * `lend`, also when the test failed or ran out of time, by an admin who signs
 * in from `address`, as the test's own browsers may be closed by then.
 */
async function lendFlag(
  browser: Browser,
  key: string,
  address: string,
  lend: (set: (admin: Page, change: Partial<FlagSettings>) => Promise<void>) => Promise<void>,
) {
  const before: Flag[] = [];
  await lend(async (admin, change) => {
    const now = await flagNow(admin, key);
    before.push(now);
    const always = { enabled: true, startsAt: null, endsAt: null };
    await saveFlag(admin, key, { ...settingsOf(now), ...always, ...change });
  });
  const [first] = before;
  if (!first) return;
  const admin = await tabletFor(browser, ADMIN, address);
  await saveFlag(admin, key, settingsOf(first));
  await admin.context().close();
}

/**
 * `waiterInn.switchOff` switches the inn off for waiters only, and
 * `stockTracking.switchOn` has tickets use stock: that follows the `stock`
 * flag's own default, not a role's target (EPIC-09/D10), and shows the stock
 * screen to everyone who may see stock. Each flag is put back before the
 * fixture lets go of it. The stock is held last, after the tables and the inn.
 */
const test = mergeTests(tables, inn, stock).extend<{
  waiterInn: { switchOff: (admin: Page) => Promise<void> };
  stockTracking: { switchOn: (admin: Page) => Promise<void> };
}>({
  waiterInn: [
    ({ browser, tablesHeld: _tablesHeld, innHeld: _innHeld }, use) =>
      lendFlag(browser, "inn", "198.51.100.224", (set) =>
        use({
          switchOff: (admin) =>
            set(admin, {
              targets: [{ targetType: "role", subjectId: WAITER.role, value: false }],
            }),
        }),
      ),
    { timeout: 60_000 },
  ],
  stockTracking: [
    ({ browser, tablesHeld: _tablesHeld, stockHeld: _stockHeld }, use) =>
      lendFlag(browser, "stock", "198.51.100.59", (set) =>
        use({ switchOn: (admin) => set(admin, { defaultValue: true, targets: [] }) }),
      ),
    { timeout: 60_000 },
  ],
});

/**
 * The cashier's screen at tablet width: "Open the day" (FEATURE-0302, task
 * 2.5) and the approval queue (FEATURE-0304, task 4.5). Then the station
 * screens those rounds go to (FEATURE-0305, task 5.6), and the waiter's floor
 * and bill at phone width (FEATURE-0306), the stock a ready ticket uses
 * (FEATURE-0908, task 8.4) and the servings left of it on the bill's menu
 * (FEATURE-0910, task 10.1), what an untracked serve and a new recipe change
 * (FEATURE-0912, task 12.2), a reservation being seated, which opens a bill
 * (FEATURE-0503, task 3.6), also from the table board (FEATURE-0506, task
 * 6.1), what a guest sees on the page of a
 * table with an open bill (FEATURE-0808, task 8.2), and the payment sheet (FEATURE-0402,
 * task 2.8) with its split step (FEATURE-0403, task 3.4) and its discounts
 * (FEATURE-0404, task 4.5), admin's void on the bill (FEATURE-0405, task
 * 5.2), charges to the guest's phone and admin's review of a payment entered
 * by hand (FEATURE-0410, tasks 10.9 and 10.10), a card on the provider's form
 * (FEATURE-0411, task 11.4), a charge to a guest's room (FEATURE-0612, task
 * 12.1), front desk's payments and corrections on a guest's folio
 * (FEATURE-0611, task 11.1) and the guest's check-out (task 11.2), also by
 * CBE Birr (FEATURE-0412, task 12.3), the day's
 * close (FEATURE-0406, task 6.4), admin's
 * Overview of the day, open and closed (FEATURE-0707, task 7.1), and admin's
 * Reports with the day still open and its exceptions (FEATURE-0708), also of a
 * round sent back (FEATURE-0711, task 11.3): the
 * venue has one business day at a time, so every test that needs one is here.
 * They run in one project only, one after the other, and each closes the day
 * it opened. Each browser signs in from its own address, so these use up no
 * other spec's sign-in limit. The tests of a room's folio hold the inn too:
 * always the tables first, then the inn, so no two tests wait for each other.
 */
test.describe.configure({ mode: "default" });
test.skip(
  ({ viewport }) => viewport?.width !== 768,
  "Only in the tablet project: the venue has one business day at a time",
);
// A table given to a waiter meanwhile would refuse everyone else.
test.beforeEach(({ tablesHeld }) => tablesHeld);

const unique = () => `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

/** The width waiters' screens are used at. */
const PHONE = { width: 375, height: 812 };

async function tabletFor(
  browser: Browser,
  account: E2eAccount,
  address: string,
  size = test.info().project.use.viewport ?? null,
): Promise<Page> {
  const { baseURL } = test.info().project.use;
  const context = await browser.newContext({
    baseURL,
    viewport: size,
    extraHTTPHeaders: { "x-forwarded-for": address },
  });
  const page = await context.newPage();
  await signIn(page, account);
  return page;
}

const phoneFor = (browser: Browser, account: E2eAccount, address: string) =>
  tabletFor(browser, account, address, PHONE);

/** Reads through the API as the signed-in person. */
const read = <T>(page: Page, path: string): Promise<T> =>
  page.evaluate(
    async (url) => ((await (await fetch(url)).json()) as { data: T }).data,
    `/api/v1/${path}`,
  );

/** Writes through the API as the signed-in person, and returns the answer's data. */
async function send<T = { id: string }>(
  page: Page,
  path: string,
  body?: object,
  method = "POST",
): Promise<T> {
  return page.evaluate(
    async ([url, json, verb]) => {
      const response = await fetch(url, {
        method: verb,
        headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
        ...(json === null ? {} : { body: json }),
      });
      if (!response.ok) throw new Error(`${url} answered ${response.status}`);
      return ((await response.json()) as { data: T }).data;
    },
    [
      path.startsWith("/") ? path : `/api/v1/${path}`,
      body ? JSON.stringify(body) : null,
      method,
    ] as const,
  );
}

/**
 * Closes the day through the API if one is open, with the cash it expects.
 * Bills still open are voided first, which takes admin; a charge that waits on
 * one is cancelled before that. A bill with a part paid can't be voided, so
 * the rest of it is paid in cash.
 */
async function closeDay(page: Page) {
  if (!(await read(page, "day"))) return;
  const open = await read<{ openBills: { id: string }[] }>(page, "day/close");
  for (const { id } of open.openBills) {
    const { parts } = await read<{
      parts: { id: string; status: string; pendingCharge: { id: string } | null }[];
    }>(page, `bills/${id}/payment`);
    const partPaid = parts.some(({ status }) => status === "paid");
    for (const { id: partId, status, pendingCharge } of parts) {
      if (pendingCharge) await send(page, `charges/${pendingCharge.id}/cancel`);
      if (partPaid && status === "due") {
        await send(page, `bill-parts/${partId}/payments`, { entry: "counter", method: "cash" });
      }
    }
  }
  const { openBills, expectedCash } = await read<{
    openBills: { id: string }[];
    expectedCash: number;
  }>(page, "day/close");
  for (const { id } of openBills) await send(page, `bills/${id}/void`, { reason: "Test bill" });
  await send(page, "day/close", { countedCash: expectedCash });
}

test("the cashier opens the day, and a second open day is refused", async ({ browser }) => {
  const cashier = await tabletFor(browser, CASHIER, "198.51.100.46");
  await closeDay(cashier); // Left open when an earlier try failed.
  await cashier.goto("/cashier");

  // A second till that hears no live updates, so its form stays as it is.
  const second = await tabletFor(browser, ADMIN, "198.51.100.47");
  await second.route("**/api/realtime/**", (route) => route.abort());
  await second.goto("/cashier");
  const day = (page: Page) => page.getByRole("region", { name: "Business day" });
  const float = (page: Page) => day(page).getByLabel("Opening float (ETB)");
  await float(second).fill("900");

  await float(cashier).fill("2,000.50");
  await day(cashier).getByRole("button", { name: "Open the day" }).click();
  await expect(day(cashier).getByText("The day is open")).toBeVisible();
  await expect(day(cashier)).toContainText("2,000.50 ETB");
  await expect(day(cashier)).toContainText(`by ${CASHIER.name}`);

  await day(second).getByRole("button", { name: "Open the day" }).click();
  await expect(day(second).getByRole("alert")).toHaveText(
    "The day is already open. The float you entered was not saved.",
  );
  await expect(day(second)).toContainText("2,000.50 ETB");
  await expect(float(second)).toHaveCount(0);

  await closeDay(cashier);
  await cashier.context().close();
  await second.context().close();
});

/** The parts of a bill this spec reads. */
interface Bill {
  id: string;
  rounds: { id: string; status: string; rejectReason: string | null; rejectNote: string | null }[];
}

interface MenuItem {
  id: string;
  name: string;
  serves: { id: string }[];
}

/** Adds a category with a beer for the bar and tibs for the kitchen, and a table. */
async function addMenuAndTable(admin: Page) {
  const id = unique();
  const categoryId = (await send(admin, "menu/categories", { name: `Specials ${id}` })).id;
  const item = (name: string, station: string, price: number) =>
    send<MenuItem>(admin, "menu/items", { categoryId, name: `${name} ${id}`, station, price });
  const beer = await item("Beer", "bar", 12_000);
  const tibs = await item("Tibs", "kitchen", 45_000);
  const sectionId = (await send(admin, "venue/sections", { name: `Lounge ${id}` })).id;
  const label = `T2-${id.slice(-6)}`;
  const table = await send(admin, "venue/tables", { sectionId, label, seats: 4 });
  return { categoryId, beer, tibs, table: { id: table.id, label } };
}

/** Sends a round of `lines` to the cashier, as the bill's owner, and returns its id. */
async function sendRound(owner: Page, billId: string, lines: [MenuItem, number][]) {
  let bill: Bill | undefined;
  for (const [{ serves }, quantity] of lines) {
    bill = await send<Bill>(owner, `bills/${billId}/draft/items`, {
      serveId: serves[0]!.id,
      quantity,
    });
  }
  const { id } = bill!.rounds[0]!;
  await send(owner, `rounds/${id}/send`);
  return id;
}

test("two rounds wait, the older first, and the cashier decides them", async ({ browser }) => {
  // Admin sets up the menu and the table, and owns the two bills.
  const owner = await tabletFor(browser, ADMIN, "198.51.100.48");
  await closeDay(owner); // Left open when an earlier try failed.
  await send(owner, "day", { openingFloat: 0 });
  const { beer, tibs, table } = await addMenuAndTable(owner);
  const { label } = table;
  const tableBill = await send(owner, "bills", { tableId: table.id });
  const tab = await send(owner, "tabs", { tabName: "Yonas" });

  const cashier = await tabletFor(browser, CASHIER, "198.51.100.49");
  await cashier.goto("/cashier");
  const queue = cashier.getByRole("region", { name: "Waiting for approval" });
  await expect(queue.getByText("No rounds are waiting for approval.")).toBeVisible();

  // No reload: the `round.changed` signal brings each round in.
  await sendRound(owner, tableBill.id, [
    [beer, 2],
    [tibs, 1],
  ]);
  const cards = queue.getByRole("article");
  await expect(cards).toHaveCount(1);
  await sendRound(owner, tab.id, [[beer, 1]]);
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0)).toContainText(label);
  await expect(cards.nth(0)).toContainText(ADMIN.name);
  await expect(cards.nth(0)).toContainText("690.00 ETB");
  await expect(cards.nth(1)).toContainText("Yonas");

  await queue.getByRole("button", { name: `Approve ${label}, round 1` }).click();
  await expect(queue.getByText(/approved and sent to the bar and the kitchen/)).toBeVisible();
  await expect(cards).toHaveCount(1);

  await queue.getByRole("button", { name: "Reject Yonas, round 1" }).click();
  await queue.getByText("Other", { exact: true }).click();
  await queue.getByRole("button", { name: "Reject round" }).click();
  await expect(queue.getByText("Say what is wrong")).toBeVisible();
  await queue.getByLabel("Note").fill("Ask which beer");
  await queue.getByRole("button", { name: "Reject round" }).click();
  await expect(queue.getByText(/sent back to/)).toBeVisible();
  await expect(cards).toHaveCount(0);

  const roundOf = (billId: string) =>
    owner.evaluate(async (url) => {
      const { data } = (await (await fetch(url)).json()) as { data: Bill };
      return data.rounds[0];
    }, `/api/v1/bills/${billId}`);
  expect(await roundOf(tableBill.id)).toMatchObject({ status: "approved" });
  expect(await roundOf(tab.id)).toMatchObject({
    status: "rejected",
    rejectReason: "other",
    rejectNote: "Ask which beer",
  });

  await closeDay(owner);
  await cashier.context().close();
  await owner.context().close();
});

test("the bar and the kitchen each prepare their own tickets", async ({ browser }) => {
  // Admin owns the table's bill and approves; the bartender owns the tab.
  const admin = await tabletFor(browser, ADMIN, "198.51.100.54");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { beer, tibs, table } = await addMenuAndTable(admin);

  const bartender = await tabletFor(browser, BARTENDER, "198.51.100.55");
  await expect(bartender).toHaveURL(/\/station\/bar$/);
  const kitchen = await tabletFor(browser, KITCHEN, "198.51.100.56");
  await expect(kitchen).toHaveURL(/\/station\/kitchen$/);
  const section = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
  const tickets = (page: Page, name: string) => section(page, name).getByRole("article");
  await expect(section(bartender, "To prepare")).toContainText("No tickets to prepare.");
  await expect(bartender.getByText(/being built/i)).toHaveCount(0);

  // No reload: the `ticket.changed` signal brings each ticket in.
  const approve = async (owner: Page, billId: string, lines: [MenuItem, number][]) =>
    send(admin, `rounds/${await sendRound(owner, billId, lines)}/approve`);
  const tableBill = await send(admin, "bills", { tableId: table.id });
  await approve(admin, tableBill.id, [
    [beer, 2],
    [tibs, 1],
  ]);
  const tab = await send(bartender, "tabs", { tabName: "Yonas" });
  await approve(bartender, tab.id, [[beer, 1]]);

  // "Bartender opens the bar queue": no kitchen tickets are shown.
  await expect(tickets(bartender, "To prepare")).toHaveCount(2);
  await expect(tickets(bartender, "To prepare").nth(0)).toContainText("B-1");
  await expect(tickets(bartender, "To prepare").nth(0)).toContainText(table.label);
  await expect(tickets(bartender, "To prepare").nth(1)).toContainText("B-2");
  await expect(bartender.getByText("K-1", { exact: true })).toHaveCount(0);
  await expect(tickets(kitchen, "To prepare")).toHaveCount(1);
  await expect(tickets(kitchen, "To prepare")).toContainText("K-1");

  await kitchen.getByRole("button", { name: "Ready K-1" }).click();
  await expect(kitchen.getByText("K-1 is ready for pickup.")).toBeVisible();
  await expect(tickets(kitchen, "Ready for pickup")).toContainText(
    `Waiting for ${ADMIN.name} to pick up.`,
  );
  await expect(tickets(kitchen, "To prepare")).toHaveCount(0);

  await bartender.getByRole("button", { name: "Ready B-1" }).click();
  await expect(tickets(bartender, "Ready for pickup")).toContainText("B-1");
  // Counter serve is one tap, and only on the bartender's own tab.
  await expect(bartender.getByRole("button", { name: "Serve B-1" })).toHaveCount(0);
  await bartender.getByRole("button", { name: "Serve B-2" }).click();
  await expect(bartender.getByText("B-2 is served.")).toBeVisible();
  await expect(tickets(bartender, "To prepare")).toHaveCount(0);
  await expect(section(bartender, "Served in the last two hours")).toContainText("B-2 · Yonas");

  // Nothing runs off the side at 768 px.
  const overflow = await bartender.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);

  await closeDay(admin);
  for (const page of [bartender, kitchen, admin]) await page.context().close();
});

/** Gives a table to a waiter, by their account. */
async function assign(admin: Page, tableId: string, { email }: E2eAccount) {
  const staff = await read<{ id: string; email: string }[]>(admin, "staff");
  const waiterId = staff.find((one) => one.email === email)!.id;
  await send(admin, `venue/tables/${tableId}/waiter`, { waiterId, version: 0 }, "PUT");
}

/** The link in a table's QR code. */
async function qrLink(admin: Page, tableId: string) {
  const codes = await read<{ id: string; link: string }[]>(admin, "venue/tables/qr-codes");
  return codes.find(({ id }) => id === tableId)!.link;
}

/** A guest calls a waiter from the table's QR page. */
async function callFrom(admin: Page, tableId: string) {
  const code = (await qrLink(admin, tableId)).split("/t/")[1];
  await admin.evaluate(async (url) => {
    const response = await fetch(url, { method: "POST" });
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  }, `/api/public/tables/${code}/call`);
}

const billId = (page: Page) => page.url().split("/").at(-1)!;
const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** A notification at the top of the screen, by its title. */
const noticeOf = (page: Page, title: string) =>
  page
    .getByRole("region", { name: "Notifications" })
    .getByRole("listitem")
    .filter({ hasText: title });

/** A table on the board, whether it can be opened or is locked. */
const tableOn = (page: Page, label: string) =>
  page
    .getByRole("region", { name: "Tables", exact: true })
    .getByRole("listitem")
    .filter({ hasText: label });

test("a table with one ticket ready and one being prepared is ready to serve", async ({
  browser,
}) => {
  const admin = await tabletFor(browser, ADMIN, "198.51.100.70");
  await closeDay(admin); // Left open when an earlier try failed.
  const { beer, tibs, table } = await addMenuAndTable(admin);

  const waiter = await phoneFor(browser, WAITER, "198.51.100.71");
  await expect(waiter).toHaveURL(/\/floor$/);
  await expect(waiter.getByText(/being built/i)).toHaveCount(0);
  const tile = tableOn(waiter, table.label);
  await expect(tile).toContainText("Free");

  // "First waiter in before the cashier".
  await tile.getByRole("button").click();
  await expect(waiter.getByText("The day has not been opened yet. Ask the cashier.")).toBeVisible();
  await expect(waiter).toHaveURL(/\/floor$/);
  await send(admin, "day", { openingFloat: 0 });

  let opened = 0;
  waiter.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/api/v1/bills")) opened += 1;
  });
  await tile.getByRole("button").dblclick();
  await expect(waiter).toHaveURL(/\/floor\/bills\/[0-9a-f-]{36}$/);
  await expect(waiter.getByRole("heading", { name: table.label })).toBeVisible();
  expect(opened).toBe(1);

  const roundId = await sendRound(waiter, billId(waiter), [
    [beer, 2],
    [tibs, 1],
  ]);
  // Next kept the floor while the bill was open: what it said then is gone.
  await waiter.getByRole("link", { name: "Floor", exact: true }).click();
  await expect(tile).toContainText("Awaiting cashier");
  await expect(waiter.getByText(/The day has not been opened/)).toHaveCount(0);

  // No reload from here: the signals bring each change in.
  await send(admin, `rounds/${roundId}/approve`);
  await expect(tile).toContainText("Preparing");
  await expect(tile).toContainText("690.00 ETB");
  const { queued } = await read<{ queued: { id: string }[] }>(admin, "stations/bar/tickets");
  await send(admin, `tickets/${queued[0]!.id}/ready`);
  await expect(tile).toContainText("Ready to serve");
  await expect(tile).not.toContainText("Preparing");
  expect(await overflow(waiter)).toBe(0);

  await closeDay(admin);
  for (const page of [waiter, admin]) await page.context().close();
});

/** A round on the bill's screen. */
const roundCard = (page: Page, seq: number) =>
  page.getByRole("article", { name: `Round ${seq}`, exact: true });

test("a waiter orders drinks and food at a free table, and serves both tickets", async ({
  browser,
}) => {
  // The whole order flow, by three people: longer than one test gets.
  test.slow();
  const admin = await tabletFor(browser, ADMIN, "198.51.100.79");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { beer, tibs, table } = await addMenuAndTable(admin);
  const cashier = await tabletFor(browser, CASHIER, "198.51.100.80");
  await cashier.goto("/cashier");

  const waiter = await phoneFor(browser, WAITER, "198.51.100.81");
  await tableOn(waiter, table.label).getByRole("button").click();
  await expect(waiter).toHaveURL(/\/floor\/bills\/[0-9a-f-]{36}$/);
  const bill = waiter.getByRole("region", { name: "Bill" });
  await expect(bill).toContainText(table.label);
  await expect(bill).toContainText("Your bill");

  // A quick double tap is two beers.
  await waiter.getByRole("button", { name: `Add one ${beer.name}` }).dblclick();
  await waiter.getByRole("button", { name: `Add one ${tibs.name}` }).click();
  await waiter.getByRole("button", { name: "See the round · 3 items" }).click();
  const draft = waiter.getByRole("region", { name: "Current round" });
  await expect(draft).toContainText("690.00 ETB");
  await draft.getByRole("button", { name: `Add note ${tibs.name}` }).click();
  await draft.getByLabel(`Note for ${tibs.name}`).fill("no chilli");
  await draft.getByRole("button", { name: "Save note" }).click();
  expect(await overflow(waiter)).toBe(0);
  await draft.getByRole("button", { name: "Send to cashier" }).click();
  await expect(draft.getByText("Round 1 was sent to the cashier.")).toBeVisible();
  await expect(roundCard(waiter, 1)).toContainText("Awaiting cashier");
  await expect(roundCard(waiter, 1).getByRole("button")).toHaveCount(0);
  await expect(bill).toContainText("Not yet approved690.00 ETB");

  // No reload on either side.
  const queue = cashier.getByRole("region", { name: "Waiting for approval" });
  const card = queue.getByRole("article", { name: table.label });
  await expect(card).toContainText(`2× ${beer.name}`);
  await expect(card).toContainText("no chilli");
  await card.getByRole("button", { name: /^Approve/ }).click();
  await expect(roundCard(waiter, 1)).toContainText("Preparing");
  await expect(bill).toContainText("Total690.00 ETB");
  await expect(bill).not.toContainText("Not yet approved");
  await waiter.getByRole("link", { name: "Back to the floor" }).click();
  await expect(tableOn(waiter, table.label)).toContainText("Preparing");
  await tableOn(waiter, table.label).getByRole("button").click();

  // "Round with drinks and food": each station marks its own ticket ready.
  const markReady = async (station: string) => {
    const { queued } = await read<{ queued: { id: string }[] }>(
      admin,
      `stations/${station}/tickets`,
    );
    await send(admin, `tickets/${queued[0]!.id}/ready`);
  };
  const toServe = waiter.getByRole("region", { name: "Ready to serve" });
  await expect(roundCard(waiter, 1)).toContainText("Preparing");
  await expect(toServe).toHaveCount(0);
  await markReady("bar");
  await expect(toServe.getByRole("article")).toHaveCount(1);
  await expect(toServe).toContainText(`2× ${beer.name}`);
  expect(await overflow(waiter)).toBe(0);
  await toServe.getByRole("button", { name: "Mark served B-1" }).click();
  await expect(waiter.getByText("B-1 is served.")).toBeVisible();
  // The kitchen still prepares, so the round is not served yet.
  await expect(bill).toContainText("Round 1: Preparing");
  await expect(roundCard(waiter, 1)).toContainText(/B-1\s*Served/);

  await markReady("kitchen");
  await toServe.getByRole("button", { name: "Mark served K-1" }).click();
  await expect(waiter.getByText("K-1 is served.")).toBeVisible();
  await expect(toServe).toHaveCount(0);
  await expect(roundCard(waiter, 1)).toContainText(/K-1\s*Served/);
  const { rounds } = await read<Bill>(waiter, `bills/${billId(waiter)}`);
  expect(rounds[0]!.status).toBe("served");

  await closeDay(admin);
  for (const page of [waiter, cashier, admin]) await page.context().close();
});

test("a rejected round comes back to its waiter, who edits it and sends it again", async ({
  browser,
}) => {
  const admin = await tabletFor(browser, ADMIN, "198.51.100.82");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { beer, tibs, table } = await addMenuAndTable(admin);

  const waiter = await phoneFor(browser, WAITER, "198.51.100.83");
  await tableOn(waiter, table.label).getByRole("button").click();
  await expect(waiter).toHaveURL(/\/floor\/bills\/[0-9a-f-]{36}$/);
  await waiter.getByRole("button", { name: `Add one ${beer.name}` }).click();
  await waiter.getByRole("button", { name: `Add one ${tibs.name}` }).click();
  await waiter.getByRole("button", { name: "Send to cashier" }).click();
  await expect(roundCard(waiter, 1)).toContainText("Awaiting cashier");

  // Another waiter may look at the bill, and change nothing.
  const other = await phoneFor(browser, OTHER_WAITER, "198.51.100.84");
  await other.goto(new URL(waiter.url()).pathname);
  await expect(other.getByText(`Only ${WAITER.name} can change this bill.`)).toBeVisible();
  await expect(other.getByRole("button", { name: /^Add one/ })).toHaveCount(0);

  const { rounds } = await read<Bill>(waiter, `bills/${billId(waiter)}`);
  await send(admin, `rounds/${rounds[0]!.id}/reject`, { reason: "item_unavailable" });
  // No reload: the signal brings it back.
  await expect(roundCard(waiter, 1)).toContainText("Item unavailable");
  await expect(roundCard(other, 1)).toContainText("Sent back");
  await roundCard(waiter, 1).getByRole("button", { name: "Edit round 1" }).click();
  const draft = waiter.getByRole("region", { name: "Current round" });
  await draft.getByRole("button", { name: `Remove ${tibs.name}` }).click();
  await draft.getByRole("button", { name: `One more ${beer.name}` }).click();
  await expect(draft).toContainText("240.00 ETB");
  expect(await overflow(waiter)).toBe(0);
  await draft.getByRole("button", { name: "Send to cashier" }).click();
  await expect(roundCard(waiter, 1)).toContainText("Awaiting cashier");
  await expect(roundCard(waiter, 1)).toContainText(`2× ${beer.name}`);
  // The bill no longer says why; the notification does until it is dismissed.
  const notice = noticeOf(waiter, `${table.label}: round 1 was sent back`);
  await expect(notice).toContainText("Item unavailable");
  await notice.getByRole("button", { name: /^Dismiss/ }).click();
  await expect(waiter.getByText("Item unavailable")).toHaveCount(0);

  await closeDay(admin);
  for (const page of [waiter, other, admin]) await page.context().close();
});

test("a waiter attends a call, and another waiter's table stays locked", async ({ browser }) => {
  const admin = await tabletFor(browser, ADMIN, "198.51.100.72");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { table: free } = await addMenuAndTable(admin);
  const { table: locked } = await addMenuAndTable(admin);
  await assign(admin, locked.id, OTHER_WAITER);

  const waiter = await phoneFor(browser, WAITER, "198.51.100.73");
  const other = await phoneFor(browser, OTHER_WAITER, "198.51.100.74");
  await expect(tableOn(waiter, locked.label)).toContainText("Locked");
  await expect(tableOn(waiter, locked.label)).toContainText(OTHER_WAITER.name);
  await tableOn(waiter, locked.label).click();
  await expect(tableOn(waiter, locked.label).getByRole("button")).toHaveCount(0);
  await expect(tableOn(other, locked.label)).toContainText("Your table");

  // Every waiter sees the call, without a reload.
  const call = (page: Page, label: string) =>
    page.getByRole("region", { name: "Guest calls" }).getByRole("article", { name: label });
  await callFrom(admin, free.id);
  await expect(call(waiter, free.label)).toContainText("Unassigned");
  await expect(call(other, free.label)).toBeVisible();
  await expect(tableOn(other, free.label)).toContainText("Calling");
  expect(await overflow(other)).toBe(0);

  await call(waiter, free.label)
    .getByRole("button", { name: `Attend ${free.label}` })
    .click();
  await expect(waiter).toHaveURL(/\/floor\/bills\/[0-9a-f-]{36}$/);
  await expect(call(other, free.label)).toHaveCount(0);
  await expect(tableOn(other, free.label)).toContainText("Seated");
  await expect(tableOn(other, free.label)).not.toContainText("Calling");

  // Any waiter may attend, but not open another waiter's table.
  await waiter.getByRole("link", { name: "Floor", exact: true }).click();
  await callFrom(admin, locked.id);
  // Its own waiter hears of it twice: among the calls, and as a notification.
  const calling = noticeOf(other, `Table ${locked.label} is calling`);
  await expect(call(other, locked.label)).toBeVisible();
  await expect(calling).toBeVisible();
  await call(waiter, locked.label)
    .getByRole("button", { name: /^Attend/ })
    .click();
  await expect(
    waiter.getByText(`${locked.label} is ${OTHER_WAITER.name}'s table, and has no open bill.`),
  ).toBeVisible();
  await expect(waiter).toHaveURL(/\/floor$/);
  // Attended: both go, without a reload.
  await expect(call(other, locked.label)).toHaveCount(0);
  await expect(calling).toHaveCount(0);

  await closeDay(admin);
  for (const page of [waiter, other, admin]) await page.context().close();
});

/** Books 4 guests from 20 minutes ago for 2 hours: seatable, and in Today just after midnight too. */
async function bookFor(admin: Page, place: { tableId: string } | { sectionId: string }) {
  const [date, time] = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Africa/Addis_Ababa",
    dateStyle: "short",
    timeStyle: "short",
  })
    .format(Date.now() - 20 * 60_000)
    .split(" ");
  const guestName = `Saba ${unique()}`;
  const { id } = await send(admin, "reservations", {
    guestName,
    phone: "+251911700800",
    partySize: 4,
    minutes: 120,
    date,
    time,
    ...place,
  });
  return { id, guestName };
}

/** A guest's row in today's reservations. */
const reservationOf = (page: Page, guestName: string) =>
  page.getByRole("list", { name: "Today" }).getByRole("listitem").filter({ hasText: guestName });

const openReservations = (page: Page) =>
  page.getByRole("navigation", { name: "Screens" }).getByText("Reservations").click();

/** Says that the guests left, which closes their empty bill. */
async function leftWithoutOrdering(page: Page, guestName: string) {
  const row = reservationOf(page, guestName);
  await row.getByRole("button", { name: `Left without ordering ${guestName}` }).click();
  await expect(row).toContainText("Finished");
}

test("Guest arrives: a waiter seats a reservation at its table in one tap, and has the bill", async ({
  browser,
}) => {
  // It shares two addresses with "a guest moves from the bar to the lounge".
  const admin = await tabletFor(browser, ADMIN, "198.51.100.75");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { table } = await addMenuAndTable(admin);
  const { id, guestName } = await bookFor(admin, { tableId: table.id });

  const waiter = await phoneFor(browser, WAITER, "198.51.100.76");
  await openReservations(waiter);
  await expect(reservationOf(waiter, guestName)).toContainText("Booked");
  expect(await overflow(waiter)).toBe(0);
  await reservationOf(waiter, guestName)
    .getByRole("button", { name: `Seat ${guestName}` })
    .click();

  // The table is free and nobody's, so there is nothing to ask.
  await expect(waiter).toHaveURL(/\/floor\/bills\/[0-9a-f-]{36}$/);
  await expect(waiter.getByRole("region", { name: "Bill", exact: true })).toContainText(
    table.label,
  );
  const bill = await read<{ owner: { name: string }; status: string }>(
    waiter,
    `bills/${billId(waiter)}`,
  );
  expect(bill).toMatchObject({ status: "open", owner: { name: WAITER.name } });
  const { reservations } = await read<{
    reservations: { id: string; status: string; billId: string | null }[];
  }>(admin, "reservations?view=today");
  expect(reservations.find((one) => one.id === id)).toMatchObject({
    status: "seated",
    billId: billId(waiter),
  });

  await waiter.getByRole("link", { name: "Floor", exact: true }).click();
  await expect(tableOn(waiter, table.label)).toContainText("Seated");
  await openReservations(waiter);
  await expect(reservationOf(waiter, guestName)).toContainText("Seated");
  await leftWithoutOrdering(waiter, guestName);

  await closeDay(admin);
  for (const page of [waiter, admin]) await page.context().close();
});

test("Seat a section booking: front desk picks a free table in the section that has a waiter", async ({
  browser,
}) => {
  // It shares two addresses with "a waiter attends a call".
  const admin = await tabletFor(browser, ADMIN, "198.51.100.72");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const id = unique();
  const section = await send(admin, "venue/sections", { name: `Terrace ${id}` });
  const addTable = async (name: string) => {
    const label = `${name}-${id.slice(-6)}`;
    const body = { sectionId: section.id, label, seats: 4 };
    return { id: (await send(admin, "venue/tables", body)).id, label };
  };
  const served = await addTable("S1");
  const unassigned = await addTable("S2");
  const inUse = await addTable("S3");
  await assign(admin, served.id, WAITER);
  await send(admin, "bills", { tableId: inUse.id });
  const { table: elsewhere } = await addMenuAndTable(admin);
  const { guestName } = await bookFor(admin, { sectionId: section.id });

  const desk = await phoneFor(browser, FRONT_DESK, "198.51.100.73");
  await openReservations(desk);
  await reservationOf(desk, guestName)
    .getByRole("button", { name: `Seat ${guestName}` })
    .click();
  const sheet = desk.getByRole("dialog", { name: `Seat ${guestName}` });
  await expect(sheet).toContainText(`Choose a free table in Terrace ${id}.`);
  const free = sheet.getByRole("list", { name: "Free tables" });
  await expect(free.getByRole("listitem")).toHaveCount(2);
  await expect(free).not.toContainText(inUse.label);
  await expect(free).not.toContainText(elsewhere.label);
  await expect(free.getByRole("listitem").filter({ hasText: served.label })).toContainText(
    WAITER.name,
  );
  expect(await overflow(desk)).toBe(0);

  // Front desk can't say who serves a table that has no waiter.
  await free.getByRole("button", { name: unassigned.label }).click();
  await expect(sheet).toContainText(`${unassigned.label} has no waiter`);
  await sheet.getByRole("button", { name: "Another table" }).click();
  await free.getByRole("button", { name: served.label }).click();

  // They stay on the list, and the bill is the table's waiter's.
  await expect(sheet).toHaveCount(0);
  await expect(desk.getByText(`${guestName} is seated at ${served.label}.`)).toBeVisible();
  await expect(reservationOf(desk, guestName)).toContainText("Seated");
  await expect(desk).toHaveURL(/\/reservations$/);
  const { sections } = await read<{
    sections: { tables: { id: string; bill: { owner: { name: string } } | null }[] }[];
  }>(admin, "floor");
  const seatedAt = sections.flatMap(({ tables }) => tables).find((table) => table.id === served.id);
  expect(seatedAt?.bill?.owner.name).toBe(WAITER.name);

  await leftWithoutOrdering(desk, guestName);
  await closeDay(admin);
  for (const page of [desk, admin]) await page.context().close();
});

test("Seat from the board: a waiter seats the guests of a reserved table, and has the bill", async ({
  browser,
}) => {
  // It shares two addresses with "a waiter is told a ticket is ready, until they dismiss it".
  const admin = await tabletFor(browser, ADMIN, "198.51.100.85");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { table } = await addMenuAndTable(admin);
  const { guestName } = await bookFor(admin, { tableId: table.id });

  const waiter = await phoneFor(browser, WAITER, "198.51.100.86");
  await expect(waiter).toHaveURL(/\/floor$/);
  const tile = tableOn(waiter, table.label);
  await expect(tile).toContainText("Free");
  await expect(tile).toContainText(/Reserved \d\d:\d\d/);
  await expect(tile).toContainText(`${guestName}, 4 guests`);
  const seat = tile.getByRole("button", { name: `Seat ${guestName}`, exact: true });
  await expect(seat).toBeVisible();
  expect(await overflow(waiter)).toBe(0);

  const sent: string[] = [];
  waiter.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (request.method() === "POST" && /\/(seat|bills)$/.test(pathname)) sent.push(pathname);
  });
  await seat.dblclick();

  // The table is free and nobody's, so there is nothing to ask.
  await expect(waiter).toHaveURL(/\/floor\/bills\/[0-9a-f-]{36}$/);
  await expect(waiter.getByRole("region", { name: "Bill", exact: true })).toContainText(
    table.label,
  );
  expect(sent).toEqual([expect.stringMatching(/^\/api\/v1\/reservations\/[0-9a-f-]{36}\/seat$/)]);
  const bill = await read<{ owner: { name: string }; status: string }>(
    waiter,
    `bills/${billId(waiter)}`,
  );
  expect(bill).toMatchObject({ status: "open", owner: { name: WAITER.name } });

  // The table has its guests, and nothing is left to seat.
  await waiter.getByRole("link", { name: "Floor", exact: true }).click();
  await expect(tile).toContainText("Seated");
  await expect(tile).not.toContainText("Reserved");
  await expect(seat).toHaveCount(0);

  await openReservations(waiter);
  await leftWithoutOrdering(waiter, guestName);
  await closeDay(admin);
  for (const page of [waiter, admin]) await page.context().close();
});

test("Table page shows no staff data: neither the bill nor the waiter", async ({ browser }) => {
  const admin = await tabletFor(browser, ADMIN, "198.51.100.96");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { beer, tibs, table } = await addMenuAndTable(admin);
  await assign(admin, table.id, WAITER);

  const waiter = await phoneFor(browser, WAITER, "198.51.100.97");
  const bill = await send(waiter, "bills", { tableId: table.id });
  const roundId = await sendRound(waiter, bill.id, [
    [beer, 7],
    [tibs, 3],
  ]);
  await send(admin, `rounds/${roundId}/approve`);
  // What staff see, so what the guest must not.
  await expect(tableOn(waiter, table.label)).toContainText("2,190.00 ETB");

  // A guest: a browser that never signs in.
  const context = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    viewport: PHONE,
    extraHTTPHeaders: { "x-forwarded-for": "198.51.100.98" },
  });
  const guest = await context.newPage();
  const link = await qrLink(admin, table.id);
  for (const size of [PHONE, { width: 1280, height: 800 }]) {
    await guest.setViewportSize(size);
    await guest.goto(link);
    await expect(
      guest.getByRole("heading", { level: 1, name: `Table ${table.label}`, exact: true }),
    ).toBeVisible();
    await expect(guest.getByText(beer.name)).toBeVisible();
    await expect(guest.getByRole("button", { name: "Call waiter" })).toBeVisible();
    for (const secret of [WAITER.name, ADMIN.name, "2,190.00"]) {
      await expect(guest.locator("body")).not.toContainText(secret);
    }
  }
  // Nor in what the page carries but does not draw.
  const html = await (await guest.request.get(link)).text();
  expect(html).toContain(table.label);
  for (const secret of [WAITER.name, WAITER.email, ADMIN.name, bill.id, table.id]) {
    expect(html).not.toContain(secret);
  }

  await closeDay(admin);
  await context.close();
  for (const page of [waiter, admin]) await page.context().close();
});

test("a guest moves from the bar to the lounge", async ({ browser }) => {
  const admin = await tabletFor(browser, ADMIN, "198.51.100.75");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { beer, table } = await addMenuAndTable(admin);

  const waiter = await phoneFor(browser, WAITER, "198.51.100.76");
  const tabs = waiter.getByRole("region", { name: "Open tabs" });
  await tabs.getByRole("button", { name: "Open a tab" }).click();
  await tabs.getByLabel("Guest's name").fill("Yonas");
  await tabs.getByRole("button", { name: "Open tab" }).click();
  await expect(waiter).toHaveURL(/\/floor\/bills\/[0-9a-f-]{36}$/);
  const id = billId(waiter);
  await send(admin, `rounds/${await sendRound(waiter, id, [[beer, 2]])}/approve`);

  await waiter.getByRole("link", { name: "Floor", exact: true }).click();
  const tab = tabs.getByRole("article", { name: "Yonas" });
  await expect(tab).toContainText("Your tab");
  await expect(tab).toContainText("240.00 ETB");
  await tab.getByRole("button", { name: "Move to a table" }).click();
  await tab.getByLabel("Table", { exact: true }).selectOption(table.id);
  expect(await overflow(waiter)).toBe(0);
  await tab.getByRole("button", { name: "Move", exact: true }).click();

  await expect(tabs.getByText(`Yonas is now at ${table.label}.`)).toBeVisible();
  await expect(tab).toHaveCount(0);
  await expect(tableOn(waiter, table.label)).toContainText("240.00 ETB");
  // The same bill, with its earlier round.
  await tableOn(waiter, table.label).getByRole("button").click();
  await expect(waiter).toHaveURL(new RegExp(`/floor/bills/${id}$`));
  const { rounds } = await read<Bill>(waiter, `bills/${id}`);
  expect(rounds).toHaveLength(1);

  await closeDay(admin);
  for (const page of [waiter, admin]) await page.context().close();
});

test("a bartender opens a tab at the counter", async ({ browser }) => {
  const admin = await tabletFor(browser, ADMIN, "198.51.100.77");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });

  const bartender = await tabletFor(browser, BARTENDER, "198.51.100.78");
  await expect(bartender).toHaveURL(/\/station\/bar$/);
  const tabs = bartender.getByRole("region", { name: "Open tabs" });
  await expect(tabs.getByText("No tabs are open.")).toBeVisible();
  await tabs.getByRole("button", { name: "Open a tab" }).click();
  await tabs.getByLabel("Guest's name").fill("Yonas");
  await tabs.getByRole("button", { name: "Open tab" }).click();
  // Bartenders have no `/floor`, but reach the bill.
  await expect(bartender).toHaveURL(/\/floor\/bills\/[0-9a-f-]{36}$/);
  await expect(bartender.getByRole("heading", { name: "Yonas" })).toBeVisible();

  await bartender.getByRole("link", { name: "Back to the bar" }).click();
  const tab = tabs.getByRole("article", { name: "Yonas" });
  await expect(tab).toContainText("Your tab · just opened");
  await expect(tab.getByRole("button", { name: "Move to a table" })).toBeVisible();
  expect(await overflow(bartender)).toBe(0);

  // Their tab's bill, from the list: they order from it as a waiter does.
  const { beer, tibs } = await addMenuAndTable(admin);
  await tab.getByRole("link").click();
  await expect(bartender.getByRole("heading", { name: "Bill", exact: true })).toBeVisible();
  await bartender.getByRole("button", { name: `Add one ${beer.name}` }).click();
  await bartender.getByRole("button", { name: "Send to cashier" }).click();
  await expect(roundCard(bartender, 1)).toContainText("Awaiting cashier");
  expect(await overflow(bartender)).toBe(0);
  // Its ticket goes to the bar, which is how they hear of the approval.
  const { rounds } = await read<Bill>(bartender, `bills/${billId(bartender)}`);
  await send(admin, `rounds/${rounds[0]!.id}/approve`);
  await expect(roundCard(bartender, 1)).toContainText("Preparing");

  // Food only: nothing reaches the bar, so they hear of it as the tab's owner. No reload.
  await bartender.getByRole("button", { name: `Add one ${tibs.name}` }).click();
  await bartender.getByRole("button", { name: "Send to cashier" }).click();
  await expect(roundCard(bartender, 2)).toContainText("Awaiting cashier");
  const sent = await read<Bill>(bartender, `bills/${billId(bartender)}`);
  const food = sent.rounds.find(({ status }) => status === "pending")!;
  await send(admin, `rounds/${food.id}/approve`);
  await expect(roundCard(bartender, 2)).toContainText("Preparing");
  await expect(roundCard(bartender, 2)).toContainText("K-1");

  await bartender.getByRole("link", { name: "Back to the bar" }).click();
  await expect(bartender).toHaveURL(/\/station\/bar$/);
  await expect(tab).toContainText("570.00 ETB");

  await closeDay(admin);
  for (const page of [bartender, admin]) await page.context().close();
});

test("a waiter is told a ticket is ready, until they dismiss it", async ({ browser }) => {
  const admin = await tabletFor(browser, ADMIN, "198.51.100.85");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { tibs, table } = await addMenuAndTable(admin);

  const waiter = await phoneFor(browser, WAITER, "198.51.100.86");
  const bill = await send(waiter, "bills", { tableId: table.id });
  await send(admin, `rounds/${await sendRound(waiter, bill.id, [[tibs, 1]])}/approve`);
  await expect(tableOn(waiter, table.label)).toContainText("Preparing");
  const { queued } = await read<{ queued: { id: string; label: string }[] }>(
    admin,
    "stations/kitchen/tickets",
  );
  await send(admin, `tickets/${queued[0]!.id}/ready`);

  // No reload: the signal carries it.
  const title = `Table ${table.label}: ${queued[0]!.label} is ready for pickup`;
  const notice = noticeOf(waiter, title);
  await expect(notice).toContainText("just now");
  expect(await overflow(waiter)).toBe(0);
  const dismiss = notice.getByRole("button", { name: `Dismiss ${title}` });
  expect((await dismiss.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  // Opening it leads to the bill, and dismisses nothing.
  await notice.getByRole("link").click();
  await expect(waiter).toHaveURL(new RegExp(`/floor/bills/${bill.id}$`));
  await expect(notice).toBeVisible();
  await waiter.reload();
  await expect(notice).toBeVisible();
  expect(await overflow(waiter)).toBe(0);

  await dismiss.click();
  await expect(notice).toHaveCount(0);
  const readAgain = waiter.waitForResponse((response) =>
    response.url().endsWith("/api/v1/notifications"),
  );
  await waiter.reload();
  await readAgain;
  await expect(roundCard(waiter, 1)).toContainText("Ready to serve");
  await expect(notice).toHaveCount(0);

  await closeDay(admin);
  for (const page of [waiter, admin]) await page.context().close();
});

test("a bartender is told why a round on their tab came back", async ({ browser }) => {
  const admin = await tabletFor(browser, ADMIN, "198.51.100.87");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { beer } = await addMenuAndTable(admin);

  const bartender = await tabletFor(browser, BARTENDER, "198.51.100.88");
  await expect(bartender).toHaveURL(/\/station\/bar$/);
  const tabName = `Yonas ${unique()}`;
  const tab = await send(bartender, "tabs", { tabName });
  const roundId = await sendRound(bartender, tab.id, [[beer, 1]]);
  await send(admin, `rounds/${roundId}/reject`, { reason: "other", note: "Ask which beer" });

  // No reload: the signal carries it.
  const notice = noticeOf(bartender, `${tabName}: round 1 was sent back`);
  await expect(notice).toContainText("Ask which beer");
  expect(await overflow(bartender)).toBe(0);
  await notice.getByRole("link").click();
  await expect(bartender).toHaveURL(new RegExp(`/floor/bills/${tab.id}$`));
  await expect(roundCard(bartender, 1)).toContainText("Ask which beer");
  await expect(notice).toBeVisible();
  expect(await overflow(bartender)).toBe(0);

  // Whoever signs in next on this browser has an inbox of their own.
  await bartender.getByRole("button", { name: "Sign out" }).click();
  await expect(bartender).toHaveURL(/\/sign-in$/);
  await bartender.getByLabel("Email").fill(KITCHEN.email);
  await bartender.getByLabel("Password", { exact: true }).fill(KITCHEN.password);
  await bartender.getByRole("button", { name: "Sign in" }).click();
  await expect(bartender).toHaveURL(/\/station\/kitchen$/);
  await expect(bartender.getByRole("region", { name: "To prepare", exact: true })).toBeVisible();
  // Next keeps the earlier screens in the page, hidden.
  await expect(bartender.getByText(tabName).filter({ visible: true })).toHaveCount(0);

  await closeDay(admin);
  for (const page of [bartender, admin]) await page.context().close();
});

/** How soon a change must show on another device (`live-updates`, "Live screen updates"). */
const LIVE_MS = 3_000;

/**
 * Opens a board and waits until it hears signals: the server says `ready` on
 * the stream, and what the board reads on connecting is answered. Without the
 * second, that read could bring in a change whose signal was missed.
 */
async function openListening(page: Page, path: string) {
  await page.addInitScript(() => {
    const listening = new Promise<void>((resolve) => {
      window.EventSource = class extends window.EventSource {
        constructor(url: string | URL, init?: EventSourceInit) {
          super(url, init);
          this.addEventListener("ready", () => resolve());
        }
      };
    });
    Object.assign(window, { listening });
  });
  const reading = new Set<Request>();
  page.on("request", (request) => {
    if (request.url().includes("/api/v1/")) reading.add(request);
  });
  page.on("requestfinished", (request) => reading.delete(request));
  page.on("requestfailed", (request) => reading.delete(request));
  await page.goto(path);
  await page.evaluate(() => (window as unknown as { listening: Promise<void> }).listening);
  await expect.poll(() => reading.size).toBe(0);
}

/** Taps `button`, and expects all of `shown` within 3 seconds of the tap. */
async function expectLive(
  button: Locator,
  shown: (options: { timeout: number }) => Promise<void>[],
) {
  // What the tap would wait for is no part of the 3 seconds.
  await expect(button).toBeEnabled();
  await button.scrollIntoViewIfNeeded();
  const tapped = Date.now();
  await button.click();
  // Playwright reads 0 as "no limit".
  await Promise.all(shown({ timeout: Math.max(1, LIVE_MS - (Date.now() - tapped)) }));
}

test("an approval shows on the bar board within 3 seconds", async ({ browser }) => {
  // Admin owns the bill and approves it on the cashier's screen.
  const admin = await tabletFor(browser, ADMIN, "198.51.100.89");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { beer, table } = await addMenuAndTable(admin);
  const bill = await send(admin, "bills", { tableId: table.id });
  await sendRound(admin, bill.id, [[beer, 2]]);
  await admin.goto("/cashier");

  const bartender = await tabletFor(browser, BARTENDER, "198.51.100.90");
  await openListening(bartender, "/station/bar");
  const toPrepare = bartender.getByRole("region", { name: "To prepare", exact: true });
  await expect(toPrepare).toContainText("No tickets to prepare.");

  // No reload: the `ticket.changed` signal brings it in.
  const ticket = toPrepare.getByRole("article").filter({ hasText: table.label });
  await expectLive(
    admin.getByRole("button", { name: `Approve ${table.label}, round 1` }),
    (within) => [expect(ticket).toContainText(beer.name, within)],
  );

  await closeDay(admin);
  for (const page of [bartender, admin]) await page.context().close();
});

test("a ready ticket shows on the waiter's phone within 3 seconds", async ({ browser }) => {
  // Admin approves, and marks the ticket ready on the kitchen's screen.
  const admin = await tabletFor(browser, ADMIN, "198.51.100.91");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { tibs, table } = await addMenuAndTable(admin);

  const waiter = await phoneFor(browser, WAITER, "198.51.100.92");
  const bill = await send(waiter, "bills", { tableId: table.id });
  await send(admin, `rounds/${await sendRound(waiter, bill.id, [[tibs, 1]])}/approve`);
  await admin.goto("/station/kitchen");

  await openListening(waiter, "/floor");
  const tile = tableOn(waiter, table.label);
  const notice = noticeOf(waiter, `Table ${table.label}: K-1 is ready for pickup`);
  await expect(tile).toContainText("Preparing");
  await expect(notice).toHaveCount(0);

  // No reload: `ticket.changed` updates the board, and the notification comes with its signal.
  await expectLive(admin.getByRole("button", { name: "Ready K-1" }), (within) => [
    expect(tile).toContainText("Ready to serve", within),
    expect(notice).toBeVisible(within),
  ]);
  expect(await overflow(waiter)).toBe(0);

  await closeDay(admin);
  for (const page of [waiter, admin]) await page.context().close();
});

/**
 * Has a drink use a stock item of its own, with `onHand` ml received: its one
 * serve `quantity` ml, or each of its serves, in order, its own of several.
 * The low level is 0, so nobody is told it runs low while some is left. Only
 * while the test holds the stock and has it on.
 */
async function addRecipe(
  admin: Page,
  drink: MenuItem,
  {
    onHand,
    quantity,
    lossPercent = 0,
  }: { onHand: number; quantity: number | readonly number[]; lossPercent?: number },
) {
  const name = `Keg ${unique()}`;
  const { id: stockItemId } = await send(admin, "stock/items", {
    name,
    station: "bar",
    unit: "ml",
    lowAt: 0,
    lossPercent,
  });
  await send(admin, `stock/items/${stockItemId}/receipts`, { quantity: onHand, in: "units" });
  const { serves } = await read<{ serves: { serveId: string; version: number }[] }>(
    admin,
    `stock/recipes?itemId=${drink.id}`,
  );
  for (const [index, used] of [quantity].flat().entries()) {
    const { serveId, version } = serves[index]!;
    const components = [{ stockItemId, quantity: used }];
    await send(admin, `stock/recipes/${serveId}`, { version, components }, "PUT");
  }
  return { id: stockItemId, name };
}

test("Stock screen updates live: a pint marked ready lowers the keg on another screen within 3 seconds", async ({
  browser,
  stockTracking,
}) => {
  // Admin marks the ticket ready on the bar's board.
  const admin = await tabletFor(browser, ADMIN, "198.51.100.57");
  await closeDay(admin); // Left open when an earlier try failed.
  await stockTracking.switchOn(admin);
  await send(admin, "day", { openingFloat: 0 });
  const { beer, table } = await addMenuAndTable(admin);
  // A pint of 500 ml at 12% line loss takes 560 ml.
  const keg = await addRecipe(admin, beer, { onHand: 30_000, quantity: 500, lossPercent: 12 });
  const bill = await send(admin, "bills", { tableId: table.id });
  await send(admin, `rounds/${await sendRound(admin, bill.id, [[beer, 1]])}/approve`);
  await admin.goto("/station/bar");

  const bartender = await tabletFor(browser, BARTENDER, "198.51.100.58");
  await openListening(bartender, "/stock");
  const card = bartender.getByRole("article", { name: keg.name, exact: true });
  await expect(card).toContainText("30,000 ml");

  // No reload: the `stock.changed` signal has the list read again.
  await expectLive(admin.getByRole("button", { name: "Ready B-1" }), (within) => [
    expect(card).toContainText("29,440 ml", within),
    expect(card).toContainText("used 560 ml today", within),
  ]);

  await closeDay(admin);
  for (const page of [bartender, admin]) await page.context().close();
});

/** Adds a whisky of which a single takes 40 ml and a double 80 ml, with `onHand` ml of it. */
async function addWhisky(admin: Page, categoryId: string, onHand: number) {
  const whisky = await send<MenuItem>(admin, "menu/items", {
    categoryId,
    name: `Whisky ${unique()}`,
    station: "bar",
    serves: [
      { name: "Single", price: 25_000 },
      { name: "Double", price: 48_000 },
    ],
  });
  const bottle = await addRecipe(admin, whisky, { onHand, quantity: [40, 80] });
  return { whisky, bottle };
}

/** An item with several serves on the bill's menu. */
const tileOn = (page: Page, item: MenuItem) =>
  page
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: new RegExp(`serves of ${item.name}$`) }) });

/** One serve of an item on the bill's menu, once the item's serves are open. */
function serveOn(page: Page, item: MenuItem, serve: string) {
  const label = `${item.name}, ${serve}`;
  const add = page.getByRole("button", { name: `Add one ${label}`, exact: true });
  return {
    add,
    remove: page.getByRole("button", { name: `Remove one ${label}`, exact: true }),
    inRound: page.getByRole("status", { name: `${label} in the round`, exact: true }),
    // The item's tile has the button too; the serve's own row is inside it.
    row: page.getByRole("listitem").filter({ has: add }).last(),
  };
}

test("Last singles in the bottle, then Serve with none left: a waiter sees what is left, and can't add at 0", async ({
  browser,
  stockTracking,
}) => {
  // Several sign-ins and a whole order: longer than one test gets.
  test.slow();
  const admin = await tabletFor(browser, ADMIN, "198.51.100.162");
  await closeDay(admin); // Left open when an earlier try failed.
  await stockTracking.switchOn(admin);
  await send(admin, "day", { openingFloat: 0 });
  const { categoryId, beer, table } = await addMenuAndTable(admin);
  const { whisky, bottle } = await addWhisky(admin, categoryId, 200);
  const spill = (quantity: number) =>
    send(admin, `stock/items/${bottle.id}/waste`, { quantity, in: "units", reason: "Spilled" });

  const waiter = await phoneFor(browser, WAITER, "198.51.100.163");
  const bill = await send(waiter, "bills", { tableId: table.id });
  await openListening(waiter, `/floor/bills/${bill.id}`);
  await waiter.getByRole("button", { name: `Choose serves of ${whisky.name}` }).click();
  const single = serveOn(waiter, whisky, "Single");
  const double = serveOn(waiter, whisky, "Double");
  await expect(single.row).toContainText("5 left");
  await expect(double.row).toContainText("2 left");
  expect(await overflow(waiter)).toBe(0);
  // The beer has no recipe.
  const beerTile = waiter
    .getByRole("listitem")
    .filter({ has: waiter.getByRole("button", { name: `Add one ${beer.name}` }) });
  await expect(beerTile).not.toContainText("left");

  // An old screen: until the waiter adds something, it is told what was left before.
  const before = await read(waiter, "stock/servings-left");
  let old = true;
  await waiter.route("**/api/v1/stock/servings-left", (route) =>
    old ? route.fulfill({ json: { data: before } }) : route.continue(),
  );
  await waiter.route("**/draft/items", (route) => {
    old = false;
    return route.continue();
  });
  // 70 ml are left: a single, and no double. So the item itself is not sold out.
  await spill(130);
  await expect(double.row).toContainText("2 left");
  await double.add.click();
  await expect(waiter.getByText(`${whisky.name}, Double: none left in stock`)).toBeVisible();
  await expect(double.row).toContainText("None left");
  await expect(double.add).toBeDisabled();
  await expect(double.inRound).toHaveText("0");
  await expect(single.row).toContainText("1 left");
  await expect(tileOn(waiter, whisky).getByText("Sold out")).toHaveCount(0);

  // More than are left can be ordered.
  await single.add.click();
  await single.add.click();
  await expect(single.inRound).toHaveText("2");
  const drafted = async () => {
    const { rounds } = await read<{ rounds: { items: { quantity: number }[] }[] }>(
      waiter,
      `bills/${bill.id}`,
    );
    return rounds.flatMap(({ items }) => items.map(({ quantity }) => quantity));
  };
  await expect.poll(drafted).toEqual([2]);
  await expect(single.row).toContainText("1 left");
  await expect(single.add).toBeEnabled();

  // 30 ml are left: too little for any serve, so the server marks the item sold out as well.
  await spill(40);
  await expect(single.row).toContainText("None left");
  await expect(tileOn(waiter, whisky).getByText("Sold out")).toBeVisible();
  await expect(single.add).toBeDisabled();
  // What is in the round can still be taken out.
  await single.remove.click();
  await expect(single.inRound).toHaveText("1");
  await expect.poll(drafted).toEqual([1]);

  const draft = waiter.getByRole("region", { name: "Current round" });
  await draft.getByRole("button", { name: "Send to cashier" }).click();
  await expect(draft).toContainText("Not available any more");
  expect(await overflow(waiter)).toBe(0);

  await closeDay(admin);
  for (const page of [waiter, admin]) await page.context().close();
});

test("Servings left update live: the last double poured at the bar shows on the waiter's menu within 3 seconds", async ({
  browser,
  stockTracking,
}) => {
  // Several sign-ins and a whole order: longer than one test gets.
  test.slow();
  const admin = await tabletFor(browser, ADMIN, "198.51.100.164");
  await closeDay(admin); // Left open when an earlier try failed.
  await stockTracking.switchOn(admin);
  await send(admin, "day", { openingFloat: 0 });
  const { categoryId, table } = await addMenuAndTable(admin);
  // One double and, once it is poured, 70 ml: a single is left, so the item is not sold out.
  const { whisky } = await addWhisky(admin, categoryId, 150);
  const [, doubleServe] = whisky.serves;

  const waiter = await phoneFor(browser, WAITER, "198.51.100.165");
  const bill = await send(waiter, "bills", { tableId: table.id });
  const round = await sendRound(waiter, bill.id, [[{ ...whisky, serves: [doubleServe!] }, 1]]);
  await send(admin, `rounds/${round}/approve`);
  const bartender = await tabletFor(browser, BARTENDER, "198.51.100.166");
  await bartender.goto("/station/bar");

  await openListening(waiter, `/floor/bills/${bill.id}`);
  await waiter.getByRole("button", { name: `Choose serves of ${whisky.name}` }).click();
  const single = serveOn(waiter, whisky, "Single");
  const double = serveOn(waiter, whisky, "Double");
  await expect(single.row).toContainText("3 left");
  await expect(double.row).toContainText("1 left");

  // No reload: the `stock.changed` signal has the servings read again.
  await expectLive(bartender.getByRole("button", { name: "Ready B-1" }), (within) => [
    expect(double.row).toContainText("None left", within),
    expect(double.add).toBeDisabled(within),
    expect(single.row).toContainText("1 left", within),
  ]);
  await expect(single.add).toBeEnabled();
  await expect(tileOn(waiter, whisky).getByText("Sold out")).toHaveCount(0);

  await closeDay(admin);
  for (const page of [waiter, bartender, admin]) await page.context().close();
});

test("Item with an untracked serve: the keg runs out, and only its tracked serve has none left", async ({
  browser,
  stockTracking,
}) => {
  // Several sign-ins and a whole order: longer than one test gets.
  test.slow();
  const admin = await tabletFor(browser, ADMIN, "198.51.100.57");
  await closeDay(admin); // Left open when an earlier try failed.
  await stockTracking.switchOn(admin);
  await send(admin, "day", { openingFloat: 0 });
  const { categoryId, table } = await addMenuAndTable(admin);
  const draft = await send<MenuItem>(admin, "menu/items", {
    categoryId,
    name: `Draft ${unique()}`,
    station: "bar",
    serves: [
      { name: "Pint", price: 12_000 },
      { name: "Bottled", price: 15_000 },
    ],
  });
  // One pint of 560 ml and, once it is poured, 140 ml. The bottled one has no recipe.
  await addRecipe(admin, draft, { onHand: 700, quantity: 500, lossPercent: 12 });

  const waiter = await phoneFor(browser, WAITER, "198.51.100.163");
  const bill = await send(waiter, "bills", { tableId: table.id });
  await send(admin, `rounds/${await sendRound(waiter, bill.id, [[draft, 1]])}/approve`);
  await openListening(waiter, `/floor/bills/${bill.id}`);
  await waiter.getByRole("button", { name: `Choose serves of ${draft.name}` }).click();
  const pint = serveOn(waiter, draft, "Pint");
  const bottled = serveOn(waiter, draft, "Bottled");
  await expect(pint.row).toContainText("1 left");

  await markReady(admin, "bar");
  await expect(pint.row).toContainText("None left");
  await expect(pint.add).toBeDisabled();
  await expect(bottled.row).not.toContainText("left");
  await expect(tileOn(waiter, draft).getByText("Sold out")).toHaveCount(0);

  // The server has not sold the item out either: it takes the other serve.
  await bottled.add.click();
  await expect(bottled.inRound).toHaveText("1");
  await waiter
    .getByRole("region", { name: "Current round" })
    .getByRole("button", { name: "Send to cashier" })
    .click();
  await expect(roundCard(waiter, 2)).toContainText("Awaiting cashier");

  await closeDay(admin);
  for (const page of [waiter, admin]) await page.context().close();
});

test("Pour size changed mid-shift: ten singles stay at 40 ml each, and later ones take 35 ml", async ({
  browser,
  stockTracking,
}) => {
  const admin = await tabletFor(browser, ADMIN, "198.51.100.58");
  await closeDay(admin); // Left open when an earlier try failed.
  await stockTracking.switchOn(admin);
  await send(admin, "day", { openingFloat: 0 });
  const { beer: whisky } = await addMenuAndTable(admin);
  const bottle = await addRecipe(admin, whisky, { onHand: 1_000, quantity: 40 });
  const pour = async (singles: number) => {
    const tab = await send(admin, "tabs", { tabName: `Singles ${singles}` });
    await send(admin, `rounds/${await sendRound(admin, tab.id, [[whisky, singles]])}/approve`);
    await markReady(admin, "bar");
  };

  await pour(10);
  const { serves } = await read<{ serves: { serveId: string; version: number }[] }>(
    admin,
    `stock/recipes?itemId=${whisky.id}`,
  );
  const { serveId, version } = serves[0]!;
  const components = [{ stockItemId: bottle.id, quantity: 35 }];
  await send(admin, `stock/recipes/${serveId}`, { version, components }, "PUT");
  await pour(2);

  await admin.goto(`/stock?item=${bottle.id}`);
  const sheet = admin.getByRole("dialog", { name: bottle.name, exact: true });
  await expect(sheet.getByText("530 ml", { exact: true })).toBeVisible();
  const rows = sheet.getByRole("list", { name: "Movements" }).getByRole("listitem");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("Used, ticket B-2");
  await expect(rows.nth(0)).toContainText("-70 ml");
  await expect(rows.nth(1)).toContainText("Used, ticket B-1");
  await expect(rows.nth(1)).toContainText("-400 ml");

  await closeDay(admin);
  await admin.context().close();
});

/** Marks every ticket the stations have to prepare ready, through the API. */
async function markReady(admin: Page, station: "bar" | "kitchen") {
  const { queued } = await read<{ queued: { id: string }[] }>(admin, `stations/${station}/tickets`);
  for (const { id } of queued) await send(admin, `tickets/${id}/ready`);
}

/** Has everything on the bill made and served, through the API. */
async function serveAll(admin: Page, owner: Page, id: string) {
  await markReady(admin, "bar");
  await markReady(admin, "kitchen");
  const { rounds } = await read<{
    rounds: { tickets: { id: string; status: string }[] }[];
  }>(owner, `bills/${id}`);
  for (const ticket of rounds.flatMap(({ tickets }) => tickets)) {
    if (ticket.status === "ready") await send(owner, `tickets/${ticket.id}/served`);
  }
}

const paymentSheet = (page: Page, label: string) =>
  page.getByRole("dialog", { name: `Take payment, ${label}` });

test("One ticket still preparing: payment is locked, and opens once all is served", async ({
  browser,
}) => {
  const admin = await tabletFor(browser, ADMIN, "198.51.100.120");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { beer, tibs, table } = await addMenuAndTable(admin);

  const waiter = await phoneFor(browser, WAITER, "198.51.100.121");
  const { id } = await send(waiter, "bills", { tableId: table.id });
  const round = await sendRound(waiter, id, [
    [beer, 1],
    [tibs, 1],
  ]);
  await send(admin, `rounds/${round}/approve`);
  await markReady(admin, "bar");

  await waiter.goto(`/floor/bills/${id}`);
  await waiter.getByRole("button", { name: "Mark served B-1" }).click();
  await expect(waiter.getByText("B-1 is served.")).toBeVisible();
  await waiter.getByRole("button", { name: "Take payment" }).click();
  const sheet = paymentSheet(waiter, table.label);
  await expect(sheet.getByText("Payment unlocks once every item is served")).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Record payment" })).toBeDisabled();
  await expect(sheet).toContainText("Total570.00 ETB");
  expect(await overflow(waiter)).toBe(0);

  // No reload: the signals open it once the kitchen's ticket is served too.
  await serveAll(admin, waiter, id);
  await expect(sheet.getByRole("radio", { name: "Cash" })).toBeChecked();
  await expect(sheet.getByRole("button", { name: "Record payment" })).toBeEnabled();

  await closeDay(admin);
  for (const page of [waiter, admin]) await page.context().close();
});

test("Card payment with tip: the tip is the waiter's, and the table is free", async ({
  browser,
}) => {
  const admin = await tabletFor(browser, ADMIN, "198.51.100.122");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { categoryId, table } = await addMenuAndTable(admin);
  const platter = await send<MenuItem>(admin, "menu/items", {
    categoryId,
    name: `Platter ${unique()}`,
    station: "kitchen",
    price: 110_000,
  });

  const waiter = await phoneFor(browser, WAITER, "198.51.100.123");
  const { id } = await send(waiter, "bills", { tableId: table.id });
  await send(admin, `rounds/${await sendRound(waiter, id, [[platter, 1]])}/approve`);
  await serveAll(admin, waiter, id);

  await waiter.goto(`/floor/bills/${id}`);
  await waiter.getByRole("button", { name: "Take payment" }).click();
  const sheet = paymentSheet(waiter, table.label);
  await sheet.getByText("Card", { exact: true }).click();
  await sheet.getByRole("button", { name: "Type the POS reference" }).click();
  await sheet.getByRole("button", { name: "Record payment" }).click();
  await expect(sheet.getByText("Enter the POS approval reference")).toBeVisible();
  await sheet.getByLabel("POS approval reference").fill("APP-48");
  await sheet.getByLabel("Tip (ETB), optional").fill("100");
  await expect(sheet).toContainText("To take from the guest1,200.00 ETB");
  expect(await overflow(waiter)).toBe(0);
  await sheet.getByRole("button", { name: "Record payment" }).click();
  await expect(sheet.getByText("1,200.00 ETB taken by Card, with a 100.00 ETB tip.")).toBeVisible();
  await expect(sheet.getByText("This bill is paid and closed.")).toBeVisible();

  // Revenue is the bill; the tip is counted apart, on the owner's bill.
  const { totals } = await read<{ totals: object[] }>(admin, "day/close");
  expect(totals).toEqual([{ method: "card", amount: 110_000, tips: 10_000, count: 1 }]);
  expect(await read(waiter, `bills/${id}/payment`)).toMatchObject({
    bill: { status: "paid", owner: { name: WAITER.name } },
    paid: 110_000,
    tips: 10_000,
  });

  await sheet.getByRole("button", { name: "Close" }).click();
  // The sheet says the same, and is still there for a moment.
  await expect(sheet).toHaveCount(0);
  await expect(waiter.getByText("This bill is paid and closed.")).toBeVisible();
  await waiter.getByRole("link", { name: "Back to the floor" }).click();
  await expect(tableOn(waiter, table.label)).toContainText("Free");

  await closeDay(admin);
  for (const page of [waiter, admin]) await page.context().close();
});

test("the cashier takes cash on a waiter's bill from the open bills", async ({ browser }) => {
  const admin = await tabletFor(browser, ADMIN, "198.51.100.124");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { beer, table } = await addMenuAndTable(admin);
  const cashier = await tabletFor(browser, CASHIER, "198.51.100.125");
  await cashier.goto("/cashier");
  const bills = cashier.getByRole("region", { name: "Open bills" });
  await expect(bills.getByText("No bills are open.")).toBeVisible();

  // No reload: the signals bring the bill in, and its total.
  const waiter = await phoneFor(browser, WAITER, "198.51.100.126");
  const { id } = await send(waiter, "bills", { tableId: table.id });
  await send(admin, `rounds/${await sendRound(waiter, id, [[beer, 2]])}/approve`);
  await serveAll(admin, waiter, id);
  const row = bills.getByRole("listitem").filter({ hasText: table.label });
  await expect(row).toContainText(WAITER.name);
  await expect(row).toContainText("240.00 ETB");

  await row.getByRole("button", { name: `Take payment ${table.label}` }).click();
  const sheet = paymentSheet(cashier, table.label);
  await sheet.getByRole("button", { name: "Record payment" }).click();
  await expect(sheet.getByText("240.00 ETB taken by Cash.")).toBeVisible();
  await expect(sheet).toContainText(`Taken by ${CASHIER.name}`);
  expect(await overflow(cashier)).toBe(0);
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(bills.getByText("No bills are open.")).toBeVisible();

  await closeDay(admin);
  for (const page of [waiter, cashier, admin]) await page.context().close();
});

/** A bill of 1,100 ETB at a new table, all served, with its payment sheet open on the waiter's phone. */
async function chargeable(admin: Page, waiter: Page) {
  const { categoryId, table } = await addMenuAndTable(admin);
  const platter = await send<MenuItem>(admin, "menu/items", {
    categoryId,
    name: `Platter ${unique()}`,
    station: "kitchen",
    price: 110_000,
  });
  const { id } = await send(waiter, "bills", { tableId: table.id });
  await send(admin, `rounds/${await sendRound(waiter, id, [[platter, 1]])}/approve`);
  await serveAll(admin, waiter, id);
  await waiter.goto(`/floor/bills/${id}`);
  await waiter.getByRole("button", { name: "Take payment" }).click();
  return { id, sheet: paymentSheet(waiter, table.label) };
}

/** The simulated guest answers after 4 s, and the sheet asks every 3 s. */
const GUEST_ANSWERS = { timeout: 15_000 };

test("Start a Telebirr charge: the sheet waits for the guest, then the bill is paid", async ({
  browser,
}) => {
  const admin = await tabletFor(browser, ADMIN, "198.51.100.170");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const waiter = await phoneFor(browser, WAITER, "198.51.100.171");
  const { id, sheet } = await chargeable(admin, waiter);

  let started = 0;
  waiter.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/charges")) started += 1;
  });
  await sheet.getByText("Telebirr", { exact: true }).click();
  // The last digit chooses how the simulated guest answers: 8 approves.
  await sheet.getByLabel("Guest's phone number").fill("0911 234 568");
  expect(await overflow(waiter)).toBe(0);
  await sheet.getByRole("button", { name: "Charge", exact: true }).dblclick();
  await expect(sheet.getByRole("heading", { name: "Waiting for guest to approve" })).toBeVisible();
  await expect(sheet).toContainText("Telebirr · 09•••••568 1,100.00 ETB");
  await expect(sheet.getByRole("button", { name: "Record payment" })).toHaveCount(0);
  expect(await overflow(waiter)).toBe(0);

  await expect(sheet.getByText(/^1,100\.00 ETB paid by Telebirr\. Reference/)).toBeVisible(
    GUEST_ANSWERS,
  );
  await expect(sheet.getByText("This bill is paid and closed.")).toBeVisible();
  expect(started).toBe(1);
  const { parts } = await read<{ parts: { payments: { reference: string }[] }[] }>(
    waiter,
    `bills/${id}/payment`,
  );
  // "Pay by Telebirr": the waiter and the time.
  await expect(sheet).toContainText(/Taken by .+ · \d\d:\d\d/);
  // "Look up a payment": the provider's reference is next to it.
  const { reference } = parts[0]!.payments[0]!;
  await expect(sheet).toContainText(`${reference} · Taken by ${WAITER.name}`);

  await closeDay(admin);
  for (const page of [waiter, admin]) await page.context().close();
});

test("Guest declines: the sheet says so, and the bill is paid another way", async ({ browser }) => {
  const admin = await tabletFor(browser, ADMIN, "198.51.100.172");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const waiter = await phoneFor(browser, WAITER, "198.51.100.173");
  const { id, sheet } = await chargeable(admin, waiter);

  await sheet.getByText("Telebirr", { exact: true }).click();
  // 3: the simulated guest declines.
  await sheet.getByLabel("Guest's phone number").fill("0911234563");
  await sheet.getByRole("button", { name: "Charge", exact: true }).click();
  await expect(sheet.getByRole("heading", { name: "Waiting for guest to approve" })).toBeVisible();
  await expect(sheet.getByText("Declined by guest")).toBeVisible(GUEST_ANSWERS);
  await expect(sheet.getByRole("button", { name: "Try again" })).toBeVisible();
  expect(await overflow(waiter)).toBe(0);
  expect(await read(waiter, `bills/${id}/payment`)).toMatchObject({
    paid: 0,
    due: 110_000,
    parts: [{ status: "due", payments: [], pendingCharge: null }],
  });

  await sheet.getByText("Cash", { exact: true }).click();
  await sheet.getByRole("button", { name: "Record payment" }).click();
  await expect(sheet.getByText("1,100.00 ETB taken by Cash.")).toBeVisible();
  await expect(sheet.getByText("This bill is paid and closed.")).toBeVisible();

  await closeDay(admin);
  for (const page of [waiter, admin]) await page.context().close();
});

test("Card payments: the provider's form opens, the sheet waits, then the bill is paid", async ({
  browser,
}) => {
  const admin = await tabletFor(browser, ADMIN, "198.51.100.180");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const waiter = await phoneFor(browser, WAITER, "198.51.100.181");
  const { id, sheet } = await chargeable(admin, waiter);
  // The simulated form's host does not exist; this answers in its place.
  await waiter
    .context()
    .route("https://simulated.invalid/**", (route) => route.fulfill({ body: "Card form" }));

  await sheet.getByText("Card", { exact: true }).click();
  await expect(sheet.getByLabel("Guest's phone number")).toHaveCount(0);
  expect(await overflow(waiter)).toBe(0);
  // 1,100 ETB: the last digit, 0, chooses a card that is accepted.
  await sheet.getByRole("button", { name: "Charge", exact: true }).click();
  await expect(sheet.getByRole("heading", { name: "Waiting for the card payment" })).toBeVisible();
  const opened = waiter.context().waitForEvent("page");
  await sheet.getByRole("link", { name: "Open the card form" }).click();
  const form = await opened;
  await expect(form).toHaveURL(/^https:\/\/simulated\.invalid\/card\/./);
  await form.close();
  expect(await overflow(waiter)).toBe(0);

  await expect(sheet.getByText(/^1,100\.00 ETB paid by Card\. Reference/)).toBeVisible(
    GUEST_ANSWERS,
  );
  await expect(sheet.getByText("This bill is paid and closed.")).toBeVisible();
  const { parts } = await read<{
    parts: { payments: { entry: string; method: string; reference: string }[] }[];
  }>(waiter, `bills/${id}/payment`);
  const [payment] = parts[0]!.payments;
  expect(payment).toMatchObject({ entry: "gateway", method: "card" });
  // The reference came back by itself.
  await expect(sheet).toContainText(`${payment!.reference} · Taken by ${WAITER.name}`);

  await closeDay(admin);
  for (const page of [waiter, admin]) await page.context().close();
});

test("Three ways: the parts are 333.34, 333.33 and 333.33 ETB", async ({ browser }) => {
  const admin = await tabletFor(browser, ADMIN, "198.51.100.127");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { categoryId, table } = await addMenuAndTable(admin);
  const platter = await send<MenuItem>(admin, "menu/items", {
    categoryId,
    name: `Platter ${unique()}`,
    station: "kitchen",
    price: 100_000,
  });

  const waiter = await phoneFor(browser, WAITER, "198.51.100.128");
  const { id } = await send(waiter, "bills", { tableId: table.id });
  await send(admin, `rounds/${await sendRound(waiter, id, [[platter, 1]])}/approve`);
  await serveAll(admin, waiter, id);

  await waiter.goto(`/floor/bills/${id}`);
  await waiter.getByRole("button", { name: "Take payment" }).click();
  const sheet = paymentSheet(waiter, table.label);
  await sheet.getByRole("button", { name: "Split the bill" }).click();
  await sheet.getByLabel("Number of parts").fill("3");
  await sheet.getByRole("button", { name: "Split evenly" }).click();
  await expect(sheet.getByText("Split evenly into 3 parts.")).toBeVisible();
  const parts = sheet.getByRole("list", { name: "3 of 3 parts due" }).getByRole("listitem");
  await expect(parts).toHaveCount(3);
  await expect(parts.nth(0)).toContainText("333.34 ETB");
  await expect(parts.nth(1)).toContainText("333.33 ETB");
  await expect(parts.nth(2)).toContainText("333.33 ETB");
  expect(await overflow(waiter)).toBe(0);
  expect(await read(waiter, `bills/${id}/payment`)).toMatchObject({
    total: 100_000,
    parts: [{ amountDue: 33_334 }, { amountDue: 33_333 }, { amountDue: 33_333 }],
  });

  // Nothing is paid here: a bill with a part paid can't be voided, so a failed
  // try would leave a day that the next test can't close.
  await sheet.getByRole("button", { name: "Back to one part" }).click();
  await expect(sheet.getByText("The bill is one part again.")).toBeVisible();
  await expect(sheet).toContainText("To take from the guest1,000.00 ETB");

  await closeDay(admin);
  for (const page of [waiter, admin]) await page.context().close();
});

test("Item left unassigned: payment is blocked until the Mojito is in a part", async ({
  browser,
}) => {
  const admin = await tabletFor(browser, ADMIN, "198.51.100.129");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { categoryId, beer, table } = await addMenuAndTable(admin);
  const mojito = await send<MenuItem>(admin, "menu/items", {
    categoryId,
    name: `Mojito ${unique()}`,
    station: "bar",
    price: 38_000,
  });

  const waiter = await phoneFor(browser, WAITER, "198.51.100.130");
  const { id } = await send(waiter, "bills", { tableId: table.id });
  const round = await sendRound(waiter, id, [
    [beer, 2],
    [mojito, 1],
  ]);
  await send(admin, `rounds/${round}/approve`);
  await serveAll(admin, waiter, id);

  await waiter.goto(`/floor/bills/${id}`);
  await waiter.getByRole("button", { name: "Take payment" }).click();
  const sheet = paymentSheet(waiter, table.label);
  await sheet.getByRole("button", { name: "Split the bill" }).click();
  await sheet.getByText("By item", { exact: true }).click();
  const part = (item: string) => sheet.getByLabel(item, { exact: true });
  await part(`${beer.name}, 1 of 2`).selectOption("Part 1");
  await part(`${beer.name}, 2 of 2`).selectOption("Part 2");
  await expect(sheet).toContainText(`Not in a part yet: 1× ${mojito.name}`);
  await expect(sheet).toContainText("Payment is blocked until every item is in a part.");
  await expect(sheet.getByRole("button", { name: "Record payment" })).toHaveCount(0);
  await sheet.getByRole("button", { name: "Split by item" }).click();
  await expect(sheet.getByText("Put every item in a part first.")).toBeVisible();
  await expect(part(mojito.name)).toBeFocused();
  expect(await overflow(waiter)).toBe(0);
  // Nothing was sent: the bill is still one part.
  expect(await read(waiter, `bills/${id}/payment`)).toMatchObject({ parts: [{ mode: "whole" }] });

  await part(mojito.name).selectOption("Part 1");
  await sheet.getByRole("button", { name: "Split by item" }).click();
  await expect(sheet.getByText("Split by item into 2 parts.")).toBeVisible();
  const parts = sheet.getByRole("list", { name: "2 of 2 parts due" }).getByRole("listitem");
  await expect(parts.nth(0)).toContainText(`1× ${beer.name}, 1× ${mojito.name}`);
  await expect(parts.nth(0)).toContainText("500.00 ETB");
  await expect(parts.nth(1)).toContainText("120.00 ETB");
  await expect(sheet.getByRole("button", { name: "Record payment" })).toBeEnabled();
  expect(await overflow(waiter)).toBe(0);

  await closeDay(admin);
  for (const page of [waiter, admin]) await page.context().close();
});

/** Nine digits: a room number has at most ten characters. */
const roomNumber = () =>
  String(Date.now() % 1e6).padStart(6, "0") + String(Math.floor(Math.random() * 900) + 100);

/** Checks a guest called Haile in to a new room, through the API. Beside it is an empty one. */
async function checkIn(admin: Page, nightlyRate = 350_000) {
  const id = roomNumber();
  const [occupied, empty] = [`${id}A`, `${id}B`];
  const type = await send(admin, "inn/room-types", {
    name: `Double ${id}`,
    maxGuests: 2,
    nightlyRate,
  });
  const addRoom = (number: string) =>
    send(admin, "inn/rooms", { number, floor: 1, roomTypeId: type.id });
  const room = await addRoom(occupied);
  await addRoom(empty);

  const { today } = await read<{ today: string }>(admin, "inn/board");
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000);
  const guest = `Hanna Haile ${id}`;
  const booking = await send<{ id: string; version: number }>(admin, "inn/bookings", {
    fullName: guest,
    surname: "Haile",
    phone: "+251911700800",
    guests: 2,
    checkInDate: today,
    checkOutDate: tomorrow.toISOString().slice(0, 10),
    roomId: room.id,
  });
  await send(admin, `inn/bookings/${booking.id}/check-in`, {
    roomId: room.id,
    idDocumentType: "passport",
    idNumber: `EP${id}`,
    version: booking.version,
  });
  return { bookingId: booking.id, occupied, empty };
}

test("Split bill with room charge: a wrong surname posts nothing, then one part is on the folio and one is cash", async ({
  browser,
  innHeld: _innHeld,
}) => {
  test.slow();
  const admin = await tabletFor(browser, ADMIN, "198.51.100.220");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { bookingId, occupied, empty } = await checkIn(admin);
  const roomCharges = async () => {
    const { lines } = await read<{ lines: { kind: string; amount: number }[] }>(
      admin,
      `inn/bookings/${bookingId}/folio`,
    );
    return lines.filter(({ kind }) => kind === "room_charge").map(({ amount }) => amount);
  };

  const waiter = await phoneFor(browser, WAITER, "198.51.100.221");
  const { id, sheet } = await chargeable(admin, waiter);
  await sheet.getByRole("button", { name: "Split the bill" }).click();
  await sheet.getByLabel("Number of parts").fill("2");
  await sheet.getByRole("button", { name: "Split evenly" }).click();
  await expect(sheet.getByText("Split evenly into 2 parts.")).toBeVisible();

  // "Room not occupied": only the room with a guest is offered, by its number.
  await sheet.getByText("Charge to room", { exact: true }).click();
  const room = sheet.getByLabel("Room", { exact: true });
  await expect(room.getByRole("option", { name: occupied, exact: true })).toHaveCount(1);
  await expect(room.getByRole("option", { name: empty, exact: true })).toHaveCount(0);
  await room.selectOption(occupied);

  // "Wrong surname": once only, because the fifth in 15 minutes blocks the room.
  const surname = sheet.getByLabel("Guest's surname");
  const charge = sheet.getByRole("button", { name: `Charge room ${occupied}` });
  await surname.fill("Tadesse");
  await charge.click();
  await expect(
    sheet.getByText("That surname does not match the guest in this room."),
  ).toBeVisible();
  await expect(surname).toHaveValue("Tadesse");
  expect(await roomCharges()).toEqual([]);
  expect(await read(waiter, `bills/${id}/payment`)).toMatchObject({ paid: 0 });

  await surname.fill("HAILE");
  await sheet.getByLabel("Tip (ETB), optional").fill("100");
  await expect(sheet).toContainText("To charge to the room650.00 ETB");
  expect(await overflow(waiter)).toBe(0);
  await charge.click();
  await expect(
    sheet.getByText(`650.00 ETB charged to room ${occupied}, with a 100.00 ETB tip.`),
  ).toBeVisible();
  await expect(sheet).toContainText("Paid by Room");
  await expect(sheet).not.toContainText("Hanna");
  expect(await overflow(waiter)).toBe(0);

  await expect(sheet.getByRole("heading", { name: "Pay part 2" })).toBeVisible();
  await sheet.getByRole("button", { name: "Record payment" }).click();
  await expect(sheet.getByText("550.00 ETB taken by Cash.")).toBeVisible();
  await expect(sheet.getByText("This bill is paid and closed.")).toBeVisible();
  expect(await roomCharges()).toEqual([65_000]);
  expect(await read(waiter, `bills/${id}/payment`)).toMatchObject({
    bill: { status: "paid" },
    paid: 110_000,
    tips: 10_000,
  });

  await closeDay(admin);
  for (const page of [waiter, admin]) await page.context().close();
});

test("Inn switched off: a charge to a room is refused, and is not offered any more", async ({
  browser,
  waiterInn,
}) => {
  test.slow();
  const admin = await tabletFor(browser, ADMIN, "198.51.100.222");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { bookingId, occupied } = await checkIn(admin);
  const waiter = await phoneFor(browser, WAITER, "198.51.100.223");
  const { id, sheet } = await chargeable(admin, waiter);
  const choice = sheet.getByText("Charge to room", { exact: true });
  await choice.click();
  await sheet.getByLabel("Room", { exact: true }).selectOption(occupied);
  await sheet.getByLabel("Guest's surname").fill("Haile");

  // The sheet is still open when the inn goes off, so the API has to refuse.
  await waiterInn.switchOff(admin);
  await sheet.getByRole("button", { name: `Charge room ${occupied}` }).click();
  await expect(sheet.getByText(/^Charge to room is switched off now\./)).toBeVisible();
  await expect(choice).toHaveCount(0);
  expect(await overflow(waiter)).toBe(0);
  expect(await read(waiter, `bills/${id}/payment`)).toMatchObject({ paid: 0 });
  const { lines } = await read<{ lines: { kind: string }[] }>(
    admin,
    `inn/bookings/${bookingId}/folio`,
  );
  expect(lines.filter(({ kind }) => kind === "room_charge")).toEqual([]);

  // Opened anew, the sheet does not offer it at all.
  await waiter.reload();
  await waiter.getByRole("button", { name: "Take payment" }).click();
  await expect(sheet.getByRole("radio", { name: "Cash" })).toBeChecked();
  await expect(choice).toHaveCount(0);

  await closeDay(admin);
  for (const page of [waiter, admin]) await page.context().close();
});

/** The folio on the booking's page, and the sheets it opens. */
const folioOn = (page: Page) => page.getByRole("region", { name: "Folio" });

/** A folio's lines and balance, as the API has them. */
const folioOf = (page: Page, bookingId: string) =>
  read<{
    balance: number;
    status: string;
    lines: { kind: string; amount: number; reversed: boolean }[];
  }>(page, `inn/bookings/${bookingId}/folio`);

test("Deposit on arrival: front desk takes cash on the folio, and not more than is due", async ({
  browser,
  innHeld: _innHeld,
}) => {
  test.slow();
  const admin = await tabletFor(browser, ADMIN, "198.51.100.174");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { bookingId, occupied } = await checkIn(admin);

  // The room's tile opens the booking, and its folio with it.
  const desk = await tabletFor(browser, FRONT_DESK, "198.51.100.175");
  await desk.goto("/rooms");
  await desk
    .getByRole("listitem")
    .filter({ has: desk.getByText(occupied, { exact: true }) })
    .getByRole("link")
    .click();
  await expect(desk).toHaveURL(new RegExp(`/bookings/${bookingId}$`));
  const folio = folioOn(desk);
  await expect(folio.getByRole("listitem")).toHaveCount(1);
  await expect(folio).toContainText("Balance due 3,500.00 ETB");

  await folio.getByRole("button", { name: "Take a payment" }).click();
  const sheet = desk.getByRole("dialog", { name: "Take a payment" });
  const amount = sheet.getByLabel("Amount (ETB)");
  await expect(amount).toHaveValue("3500");
  await amount.fill("5000");
  await sheet.getByRole("button", { name: "Record payment" }).click();
  await expect(sheet.getByText("The folio has 3,500.00 ETB due")).toBeVisible();
  await expect(amount).toHaveValue("5000");
  expect(await overflow(desk)).toBe(0);
  expect((await folioOf(desk, bookingId)).balance).toBe(350_000);

  await amount.fill("3,500");
  await sheet.getByRole("button", { name: "Record payment" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(folio.getByText("3,500.00 ETB taken by Cash.")).toBeVisible();
  await expect(folio.getByRole("listitem")).toHaveCount(2);
  await expect(folio.getByRole("listitem").nth(1)).toContainText("Cash -3,500.00 ETB");
  await expect(folio.getByRole("listitem").nth(1)).toContainText(FRONT_DESK.name);
  await expect(folio).toContainText("Balance due 0.00 ETB");
  await expect(folio.getByRole("button", { name: "Take a payment" })).toHaveCount(0);
  expect(await overflow(desk)).toBe(0);

  await closeDay(admin);
  for (const page of [desk, admin]) await page.context().close();
});

test("Telebirr on the folio: the sheet waits for the guest, also after a reload, then the balance drops", async ({
  browser,
  innHeld: _innHeld,
}) => {
  test.slow();
  const admin = await tabletFor(browser, ADMIN, "198.51.100.176");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { bookingId } = await checkIn(admin);
  const desk = await tabletFor(browser, FRONT_DESK, "198.51.100.177");
  await desk.goto(`/bookings/${bookingId}`);
  const folio = folioOn(desk);
  await folio.getByRole("button", { name: "Take a payment" }).click();
  const sheet = desk.getByRole("dialog", { name: "Take a payment" });

  // 3: the simulated guest declines.
  await sheet.getByText("Telebirr", { exact: true }).click();
  await sheet.getByLabel("Guest's phone number").fill("0911234563");
  await sheet.getByRole("button", { name: "Charge", exact: true }).click();
  await expect(sheet.getByRole("heading", { name: "Waiting for guest to approve" })).toBeVisible();
  await expect(sheet).toContainText("Telebirr · 09•••••563 3,500.00 ETB");
  expect(await overflow(desk)).toBe(0);
  await expect(sheet.getByText("Declined by guest")).toBeVisible(GUEST_ANSWERS);
  expect((await folioOf(desk, bookingId)).balance).toBe(350_000);

  // 8: the simulated guest approves.
  await sheet.getByLabel("Guest's phone number").fill("0911234568");
  await sheet.getByRole("button", { name: "Try again" }).click();
  await expect(sheet.getByRole("heading", { name: "Waiting for guest to approve" })).toBeVisible();
  // The page is opened anew while the charge waits, and picks it up.
  await desk.reload();
  await expect(folio).toContainText("Balance due 0.00 ETB", GUEST_ANSWERS);
  await expect(folio.getByRole("listitem").nth(1)).toContainText("Telebirr -3,500.00 ETB");
  expect((await folioOf(desk, bookingId)).balance).toBe(0);

  await closeDay(admin);
  for (const page of [desk, admin]) await page.context().close();
});

test("Wrong charge: front desk moves a bill to the right room, and the first line stays", async ({
  browser,
  innHeld: _innHeld,
}) => {
  test.slow();
  const admin = await tabletFor(browser, ADMIN, "198.51.100.178");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const wrong = await checkIn(admin);
  const right = await checkIn(admin);
  // Admin's own bill, charged to the wrong room through the API.
  const { id } = await chargeable(admin, admin);
  const { parts } = await read<{ parts: { id: string }[] }>(admin, `bills/${id}/payment`);
  const { rooms } = await read<{ rooms: { id: string; number: string }[] }>(admin, "inn/board");
  await send(admin, `bill-parts/${parts[0]!.id}/room-charge`, {
    roomId: rooms.find(({ number }) => number === wrong.occupied)!.id,
    surname: "Haile",
  });

  const desk = await tabletFor(browser, FRONT_DESK, "198.51.100.179");
  await desk.goto(`/bookings/${wrong.bookingId}`);
  const folio = folioOn(desk);
  const lines = folio.getByRole("listitem");
  await expect(lines).toHaveCount(2);
  await expect(folio).toContainText("Balance due 4,600.00 ETB");
  await lines
    .nth(1)
    .getByRole("button", { name: /^Reverse / })
    .click();
  const sheet = desk.getByRole("dialog", { name: "Reverse" });
  await sheet.getByLabel("Why is it reversed?").fill("Charged to the wrong room");
  await sheet
    .getByLabel("Which room does it belong to? (optional)")
    .selectOption(`Room ${right.occupied}`);
  await sheet.getByLabel(`Surname of the guest in room ${right.occupied}`).fill("HAILE");
  expect(await overflow(desk)).toBe(0);
  await sheet.getByRole("button", { name: `Move to room ${right.occupied}` }).click();
  await expect(sheet).toHaveCount(0);

  await expect(lines).toHaveCount(3);
  await expect(lines.nth(1)).toContainText("1,100.00 ETB");
  await expect(lines.nth(1).getByText("Reversed", { exact: true })).toBeVisible();
  await expect(lines.nth(1).getByRole("button")).toHaveCount(0);
  await expect(lines.nth(2)).toContainText("-1,100.00 ETB");
  await expect(lines.nth(2)).toContainText("Reason: Charged to the wrong room");
  await expect(folio).toContainText("Balance due 3,500.00 ETB");
  expect(await overflow(desk)).toBe(0);

  await desk.goto(`/bookings/${right.bookingId}`);
  await expect(lines).toHaveCount(2);
  await expect(lines.nth(1)).toContainText(`from room ${wrong.occupied}`);
  await expect(folio).toContainText("Balance due 4,600.00 ETB");

  await closeDay(admin);
  for (const page of [desk, admin]) await page.context().close();
});

/** The check-out sheet on the booking's page. */
const checkOutSheet = (page: Page) => page.getByRole("dialog", { name: "Check out" });

test("Balance due: a guest is not checked out until what is on the folio is paid", async ({
  browser,
  innHeld: _innHeld,
}) => {
  test.slow();
  const admin = await tabletFor(browser, ADMIN, "198.51.100.185");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { bookingId, occupied } = await checkIn(admin);

  // It hears no live updates, so what is charged meanwhile is not on its folio yet.
  const desk = await tabletFor(browser, FRONT_DESK, "198.51.100.186");
  await desk.route("**/api/realtime/**", (route) => route.abort());
  await desk.goto(`/bookings/${bookingId}`);
  await desk.getByRole("button", { name: "Check out" }).click();
  const sheet = checkOutSheet(desk);
  const checkOut = sheet.getByRole("button", { name: "Check out" });
  await expect(sheet.getByRole("listitem")).toHaveCount(1);
  await expect(sheet).toContainText("Balance due 3,500.00 ETB");
  await expect(sheet.getByRole("group", { name: "Take payment of 3,500.00 ETB by" })).toBeVisible();
  await expect(checkOut).toHaveCount(0);
  expect(await overflow(desk)).toBe(0);
  await sheet.getByRole("button", { name: "Record payment" }).click();
  await expect(sheet.getByText("3,500.00 ETB taken by Cash.")).toBeVisible();
  await expect(checkOut).toBeVisible();

  // Admin's own bill is charged to the room before the guest leaves.
  const { id } = await chargeable(admin, admin);
  const { parts } = await read<{ parts: { id: string }[] }>(admin, `bills/${id}/payment`);
  const { rooms } = await read<{ rooms: { id: string; number: string }[] }>(admin, "inn/board");
  await send(admin, `bill-parts/${parts[0]!.id}/room-charge`, {
    roomId: rooms.find(({ number }) => number === occupied)!.id,
    surname: "Haile",
  });
  await checkOut.click();
  await expect(sheet.getByText("Not checked out: the folio had 1,100.00 ETB due.")).toBeVisible();
  await expect(sheet).toContainText("Balance due 1,100.00 ETB");
  await expect(checkOut).toHaveCount(0);
  expect(await overflow(desk)).toBe(0);
  expect(await read(admin, `inn/bookings/${bookingId}`)).toMatchObject({ status: "checked_in" });
  expect(await folioOf(desk, bookingId)).toMatchObject({ balance: 110_000, status: "open" });

  await sheet.getByRole("button", { name: "Take payment of 1,100.00 ETB" }).click();
  await sheet.getByRole("button", { name: "Record payment" }).click();
  await checkOut.click();
  await expect(sheet).toHaveCount(0);
  await expect(desk.getByText(`out of room ${occupied}.`)).toBeVisible();
  expect(await read(admin, `inn/bookings/${bookingId}`)).toMatchObject({ status: "checked_out" });

  await closeDay(admin);
  for (const page of [desk, admin]) await page.context().close();
});

test("Check-out by CBE Birr: the balance is zero once the provider confirms, with its reference", async ({
  browser,
  innHeld: _innHeld,
}) => {
  test.slow();
  const admin = await tabletFor(browser, ADMIN, "198.51.100.41");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { bookingId, occupied } = await checkIn(admin, 700_000);
  const desk = await tabletFor(browser, FRONT_DESK, "198.51.100.143");
  await desk.goto(`/bookings/${bookingId}`);
  await desk.getByRole("button", { name: "Check out" }).click();
  const sheet = checkOutSheet(desk);
  const checkOut = sheet.getByRole("button", { name: "Check out" });
  await expect(sheet).toContainText("Balance due 7,000.00 ETB");

  await sheet.getByText("CBE Birr", { exact: true }).click();
  await sheet.getByLabel("Guest's phone number").fill("0911234568");
  const answer = desk.waitForResponse(
    (response) => response.request().method() === "POST" && response.url().endsWith("/charges"),
  );
  await sheet.getByRole("button", { name: "Charge", exact: true }).click();
  const { data: charge } = (await (await answer).json()) as { data: { id: string } };
  await expect(sheet.getByRole("heading", { name: "Waiting for guest to approve" })).toBeVisible();
  await expect(sheet).toContainText("CBE Birr · 09•••••568 7,000.00 ETB");
  // Nothing is paid before the provider confirms.
  await expect(checkOut).toHaveCount(0);
  expect((await folioOf(desk, bookingId)).balance).toBe(700_000);
  expect(await overflow(desk)).toBe(0);

  // The code the simulated provider sends the guest.
  await sheet.getByLabel("Code from the guest").fill("123456");
  await sheet.getByRole("button", { name: "Confirm the code" }).click();
  await expect(sheet).toContainText("Balance due 0.00 ETB", GUEST_ANSWERS);
  await expect(sheet.getByRole("listitem").nth(1)).toContainText("CBE Birr -7,000.00 ETB");
  const { status, providerRef } = await read<{ status: string; providerRef: string }>(
    desk,
    `charges/${charge.id}`,
  );
  expect(status).toBe("succeeded");
  expect(providerRef).toMatch(/^SIM-/);
  await expect(
    sheet.getByText(`7,000.00 ETB paid by CBE Birr. Reference ${providerRef}.`),
  ).toBeVisible();
  expect((await folioOf(desk, bookingId)).balance).toBe(0);
  expect(await overflow(desk)).toBe(0);

  await checkOut.click();
  await expect(sheet).toHaveCount(0);
  await expect(desk.getByText(`out of room ${occupied}.`)).toBeVisible();
  expect(await folioOf(desk, bookingId)).toMatchObject({ balance: 0, status: "closed" });

  await closeDay(admin);
  for (const page of [desk, admin]) await page.context().close();
});

test("Settled folio: the booking is checked out, its folio is closed and the room needs cleaning", async ({
  browser,
  innHeld: _innHeld,
}) => {
  test.slow();
  const admin = await tabletFor(browser, ADMIN, "198.51.100.187");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { bookingId, occupied } = await checkIn(admin);
  const { id: folioId } = await read<{ id: string }>(admin, `inn/bookings/${bookingId}/folio`);
  await send(admin, `inn/folios/${folioId}/payments`, {
    entry: "counter",
    method: "cash",
    amount: 350_000,
  });

  const desk = await tabletFor(browser, FRONT_DESK, "198.51.100.188");
  await desk.goto(`/bookings/${bookingId}`);
  await desk.getByRole("button", { name: "Check out" }).click();
  const sheet = checkOutSheet(desk);
  await expect(sheet).toContainText("Balance due 0.00 ETB");
  await expect(sheet.getByRole("button", { name: "Record payment" })).toHaveCount(0);
  expect(await overflow(desk)).toBe(0);
  await sheet.getByRole("button", { name: "Check out" }).click();
  await expect(sheet).toHaveCount(0);

  await expect(desk.getByText(`out of room ${occupied}.`)).toBeVisible();
  const booking = desk.getByRole("region", { name: "Booking" });
  await expect(booking.getByText("Checked out", { exact: true })).toBeVisible();
  await expect(desk.getByRole("button", { name: "Check out" })).toHaveCount(0);
  // The folio can still be read, and nothing on it changed.
  const folio = folioOn(desk);
  await expect(folio.getByText("Closed", { exact: true })).toBeVisible();
  await expect(folio.getByRole("listitem")).toHaveCount(2);
  await expect(folio.getByRole("button")).toHaveCount(0);
  expect(await overflow(desk)).toBe(0);
  expect(await folioOf(desk, bookingId)).toMatchObject({ balance: 0, status: "closed" });

  await desk.goto("/rooms");
  const tile = desk
    .getByRole("listitem")
    .filter({ has: desk.getByText(occupied, { exact: true }) });
  await expect(tile).toContainText("Needs cleaning");
  await expect(tile).toContainText("Vacant");

  await closeDay(admin);
  for (const page of [desk, admin]) await page.context().close();
});

test("Over the limit: a discount waits, and applies once admin approves it from the notification", async ({
  browser,
}) => {
  const admin = await tabletFor(browser, ADMIN, "198.51.100.131");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { beer, tibs, table } = await addMenuAndTable(admin);
  const waiter = await phoneFor(browser, WAITER, "198.51.100.132");
  const { id } = await send(waiter, "bills", { tableId: table.id });
  const round = await sendRound(waiter, id, [
    [beer, 1],
    [tibs, 1],
  ]);
  await send(admin, `rounds/${round}/approve`);
  await serveAll(admin, waiter, id);

  const cashier = await tabletFor(browser, CASHIER, "198.51.100.133");
  await cashier.goto("/cashier");
  await cashier.getByRole("button", { name: `Take payment ${table.label}` }).click();
  const sheet = paymentSheet(cashier, table.label);
  await sheet.getByRole("button", { name: "Discount" }).click();
  await sheet.getByText("Birr", { exact: true }).click();
  await sheet.getByLabel("Amount off (ETB)").fill("300");
  await sheet.getByRole("button", { name: "Apply discount" }).click();
  await expect(sheet.getByLabel("Reason", { exact: true })).toBeFocused();
  // Nothing was sent without a reason.
  expect(await read(admin, `bills/${id}/payment`)).toMatchObject({ adjustments: [] });
  await sheet.getByLabel("Reason", { exact: true }).selectOption("Group booking");
  await sheet.getByRole("button", { name: "Apply discount" }).click();

  // The limit is 200 ETB.
  await expect(sheet.getByText("Sent to admin.")).toBeVisible();
  const discount = sheet.getByRole("list", { name: "On this bill" }).getByRole("listitem");
  await expect(discount).toContainText("300.00 ETB off the whole bill");
  await expect(discount).toContainText("Waiting for admin approval");
  await expect(sheet).toContainText("Total570.00 ETB");
  await expect(sheet.getByRole("button", { name: "Record payment" })).toBeDisabled();
  expect(await overflow(cashier)).toBe(0);

  await admin.goto("/admin/menu");
  const title = `${table.label}: 300.00 ETB discount waits for approval`;
  await noticeOf(admin, title).getByRole("link").click();
  await expect(admin).toHaveURL(new RegExp(`/floor/bills/${id}$`));
  const waiting = admin.getByRole("region", { name: "Discounts to approve" });
  await expect(waiting.getByRole("listitem")).toContainText(`Group booking · ${CASHIER.name}`);
  await waiting.getByRole("button", { name: "Approve" }).click();
  await expect(waiting).toContainText("Approved: 300.00 ETB taken off.");
  await expect(waiting).toContainText("The total is now 270.00 ETB.");
  await expect(noticeOf(admin, title)).toHaveCount(0);

  // No reload: the signal opens payment at the new total. Nothing is paid here,
  // so a failed try leaves a bill the next test can void.
  await expect(sheet).toContainText(`${ADMIN.name} approved the discount: 300.00 ETB taken off.`);
  await expect(discount).toContainText("Applied");
  await expect(sheet).toContainText("Total270.00 ETB");
  await expect(sheet.getByRole("button", { name: "Record payment" })).toBeEnabled();
  expect(await overflow(cashier)).toBe(0);

  await closeDay(admin);
  for (const page of [cashier, waiter, admin]) await page.context().close();
});

test("Provider down: a payment entered by hand waits for admin's review", async ({ browser }) => {
  const admin = await tabletFor(browser, ADMIN, "198.51.100.160", { width: 1280, height: 800 });
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { beer, table } = await addMenuAndTable(admin);
  const waiter = await phoneFor(browser, WAITER, "198.51.100.161");
  const { id } = await send(waiter, "bills", { tableId: table.id });
  await send(admin, `rounds/${await sendRound(waiter, id, [[beer, 1]])}/approve`);
  await serveAll(admin, waiter, id);
  const { parts } = await read<{ parts: { id: string }[] }>(waiter, `bills/${id}/payment`);
  const reference = `TB-${unique()}`;
  await send(waiter, `bill-parts/${parts[0]!.id}/payments`, {
    entry: "manual",
    method: "telebirr",
    reference,
    reason: "Telebirr was down",
  });
  expect(await read(admin, `bills/${id}/payment`)).toMatchObject({ bill: { status: "paid" } });

  await admin.goto("/start");
  await admin
    .getByRole("navigation", { name: "Screens" })
    .getByRole("link", { name: "Payment review" })
    .click();
  await expect(admin).toHaveURL(/\/admin\/payments$/);
  // Other tests may leave payments here too.
  const entry = admin.getByRole("listitem").filter({ hasText: reference });
  await expect(entry).toContainText(table.label);
  await expect(entry.getByText("Manual", { exact: true })).toBeVisible();
  await expect(entry).toContainText("Telebirr 120.00 ETB");
  await expect(entry).toContainText("Reason: Telebirr was down");
  await expect(entry).toContainText(`Taken by ${WAITER.name}`);
  expect(await overflow(admin)).toBe(0);

  await entry.getByRole("button", { name: "Mark reviewed" }).click();
  await expect(admin.getByText(`Reviewed: ${table.label}, Telebirr 120.00 ETB.`)).toBeVisible();
  await expect(entry).toHaveCount(0);
  await admin.reload();
  await expect(admin.getByRole("heading", { name: "Payments to review" })).toBeVisible();
  await expect(entry).toHaveCount(0);

  await closeDay(admin);
  for (const page of [waiter, admin]) await page.context().close();
});

test("New payment: the Overview's figures rise in another browser within 5 seconds", async ({
  browser,
}) => {
  const setUp = await tabletFor(browser, ADMIN, "198.51.100.182");
  await closeDay(setUp); // Left open when an earlier try failed.
  await send(setUp, "day", { openingFloat: 0 });
  const { beer, tibs, table } = await addMenuAndTable(setUp);
  const waiter = await phoneFor(browser, WAITER, "198.51.100.183");
  const { id } = await send(waiter, "bills", { tableId: table.id });
  const round = await sendRound(waiter, id, [
    [beer, 2],
    [tibs, 1],
  ]);
  await send(setUp, `rounds/${round}/approve`);
  await serveAll(setUp, waiter, id);

  const admin = await tabletFor(browser, ADMIN, "198.51.100.184");
  await openListening(admin, "/admin/today");
  await expect(admin.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  // Inn tests post room nights meanwhile, so the bar's and the kitchen's money is compared.
  const part = (name: string) => admin.getByRole("region", { name, exact: true });
  await expect(part("Business day")).toContainText("Opened at");
  await expect(part("Bar")).toContainText("Revenue 0.00 ETB");
  await expect(part("Kitchen")).toContainText("Revenue 0.00 ETB");
  const cash = part("Money received").getByRole("row").filter({ hasText: "Cash" });
  await expect(cash).not.toContainText("690.00 ETB");
  expect(await overflow(admin)).toBe(0);

  await waiter.goto(`/floor/bills/${id}`);
  await waiter.getByRole("button", { name: "Take payment" }).click();
  const record = paymentSheet(waiter, table.label).getByRole("button", { name: "Record payment" });
  // No reload: `bill.changed` reaches the Overview, which reads at most every 3 seconds (EPIC-07/D7).
  await expect(record).toBeEnabled();
  await record.click();
  const within = { timeout: 5_000 };
  await Promise.all([
    expect(part("Bar")).toContainText("Revenue 240.00 ETB", within),
    expect(part("Kitchen")).toContainText("Revenue 450.00 ETB", within),
    expect(cash).toContainText("690.00 ETB", within),
  ]);

  await closeDay(setUp);
  for (const page of [waiter, admin, setUp]) await page.context().close();
});

/** "1,234.50 ETB", as the screens write santim. */
const etbText = (amount: number) =>
  `${(amount / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })} ETB`;

test("Station split, Open day in the range: this week's report has the open day's bar and kitchen apart, adding up", async ({
  browser,
}) => {
  const setUp = await tabletFor(browser, ADMIN, "198.51.100.191");
  await closeDay(setUp); // Left open when an earlier try failed.
  await send(setUp, "day", { openingFloat: 0 });
  const { beer, tibs, table } = await addMenuAndTable(setUp);
  const waiter = await phoneFor(browser, WAITER, "198.51.100.192");
  const { id } = await send(waiter, "bills", { tableId: table.id });
  const round = await sendRound(waiter, id, [
    [beer, 2],
    [tibs, 1],
  ]);
  await send(setUp, `rounds/${round}/approve`);
  await serveAll(setUp, waiter, id);

  const admin = await tabletFor(browser, ADMIN, "198.51.100.193");
  await admin.goto("/admin/reports");
  await admin.getByRole("button", { name: "This week" }).click();
  const revenue = admin.getByRole("region", { name: "Revenue", exact: true });
  const changes = revenue.getByText("Today's figures change until the day is closed");
  await expect(changes).toBeVisible();

  // The tests before this one sold on the same date, so what this bill adds is
  // compared. Inn tests post room nights meanwhile, so the total is not.
  const [from, to] = [
    await admin.getByLabel("From", { exact: true }).inputValue(),
    await admin.getByLabel("To", { exact: true }).inputValue(),
  ];
  const { foodAndDrink: before } = await read<{
    foodAndDrink: { total: number; bar: number; kitchen: number };
  }>(admin, `reports/revenue?from=${from}&to=${to}`);
  const expectSplit = async (bar: number, kitchen: number) => {
    await expect(revenue).toContainText(`Food and drink ${etbText(bar + kitchen)}`);
    await expect(revenue).toContainText(`Bar ${etbText(bar)} · Kitchen ${etbText(kitchen)}`);
  };
  await expectSplit(before.bar, before.kitchen);

  const { parts } = await read<{ parts: { id: string }[] }>(waiter, `bills/${id}/payment`);
  await send(waiter, `bill-parts/${parts[0]!.id}/payments`, { entry: "counter", method: "cash" });
  // The report is not live: it is read again when asked.
  await revenue.getByRole("button", { name: "Refresh" }).click();
  await expectSplit(before.bar + 24_000, before.kitchen + 45_000);
  await expect(changes).toBeVisible();
  expect(await overflow(admin)).toBe(0);

  // The bar's chip leaves the kitchen out.
  await admin.getByRole("button", { name: "Bar", exact: true }).click();
  await expect(revenue).toContainText(`Bar ${etbText(before.bar + 24_000)}`);
  await expect(revenue).not.toContainText("Kitchen");

  await closeDay(setUp);
  await revenue.getByRole("button", { name: "Refresh" }).click();
  await expect(changes).toHaveCount(0);
  for (const page of [waiter, admin, setUp]) await page.context().close();
});

/** This week's exceptions of one kind on admin's Reports, and the rows about one table. */
async function openExceptions(admin: Page, kind: string, tableLabel: string) {
  await admin.goto("/admin/reports");
  await admin.getByRole("button", { name: "This week" }).click();
  const part = admin.getByRole("region", { name: "Exceptions", exact: true });
  const chip = part.getByRole("button", { name: new RegExp(`^${kind}`) });
  await chip.click();
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  const rows = part.getByRole("list", { name: "Exceptions" }).getByRole("listitem");
  const row = rows.filter({ hasText: tableLabel });
  await expect(row).toHaveCount(1);
  // Earlier tests leave exceptions of every kind on the same dates. A row names
  // its kind alone when it has no bill, as `support/history.ts`'s rounds do.
  await expect(rows.filter({ hasNot: admin.getByText(kind, { exact: true }) })).toHaveCount(0);
  return { part, rows, row };
}

test("Discounts this week: who gave it, the amount, the reason and who approved it", async ({
  browser,
}) => {
  const admin = await tabletFor(browser, ADMIN, "198.51.100.195");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { beer, tibs, table } = await addMenuAndTable(admin);
  const waiter = await phoneFor(browser, WAITER, "198.51.100.196");
  const { id } = await send(waiter, "bills", { tableId: table.id });
  const round = await sendRound(waiter, id, [
    [beer, 1],
    [tibs, 1],
  ]);
  await send(admin, `rounds/${round}/approve`);
  await serveAll(admin, waiter, id);
  // Above the limit of 200 ETB, so admin approves it.
  const cashier = await tabletFor(browser, CASHIER, "198.51.100.197");
  await send(cashier, `bills/${id}/adjustments`, {
    kind: "discount_amount",
    amount: 30_000,
    reason: "Group booking",
  });
  const { adjustments } = await read<{ adjustments: { id: string }[] }>(
    admin,
    `bills/${id}/payment`,
  );
  await send(admin, `adjustments/${adjustments[0]!.id}/approve`);
  // It counts once its bill is paid. The bill has no part to pay while a
  // discount waits: reading it after the approval makes one of the new total.
  const { parts } = await read<{ parts: { id: string }[] }>(waiter, `bills/${id}/payment`);
  await send(waiter, `bill-parts/${parts[0]!.id}/payments`, { entry: "counter", method: "cash" });

  const { part, rows, row } = await openExceptions(admin, "Discount", table.label);
  await expect(row).toContainText(`Given by ${CASHIER.name}`);
  await expect(row).toContainText("300.00 ETB");
  await expect(row).toContainText("Reason: Group booking");
  await expect(row).toContainText(`Approved by: ${ADMIN.name}`);
  expect(await overflow(admin)).toBe(0);

  // Only the cashier's, then only the waiter's, who gave none here.
  await part.getByLabel("Staff member").selectOption(CASHIER.name);
  await expect(row).toHaveCount(1);
  await expect(rows.filter({ hasNotText: `Given by ${CASHIER.name}` })).toHaveCount(0);
  await part.getByLabel("Staff member").selectOption(WAITER.name);
  await expect(row).toHaveCount(0);

  await closeDay(admin);
  for (const page of [cashier, waiter, admin]) await page.context().close();
});

test("Manual payments to review: the method, reference, reason and staff member", async ({
  browser,
}) => {
  const admin = await tabletFor(browser, ADMIN, "198.51.100.198");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { beer, table } = await addMenuAndTable(admin);
  const waiter = await phoneFor(browser, WAITER, "198.51.100.199");
  const { id } = await send(waiter, "bills", { tableId: table.id });
  await send(admin, `rounds/${await sendRound(waiter, id, [[beer, 1]])}/approve`);
  await serveAll(admin, waiter, id);
  const { parts } = await read<{ parts: { id: string }[] }>(waiter, `bills/${id}/payment`);
  const reference = `TB-${unique()}`;
  await send(waiter, `bill-parts/${parts[0]!.id}/payments`, {
    entry: "manual",
    method: "telebirr",
    reference,
    reason: "Telebirr was down",
  });

  const { row } = await openExceptions(admin, "Manual payment", table.label);
  await expect(row).toContainText("Method: Telebirr");
  await expect(row).toContainText(`Reference: ${reference}`);
  await expect(row).toContainText("Reason: Telebirr was down");
  await expect(row).toContainText(`Taken by ${WAITER.name}`);
  await expect(row).toContainText("120.00 ETB");
  await expect(row).toContainText("Reviewed: Not yet");
  expect(await overflow(admin)).toBe(0);

  await closeDay(admin);
  for (const page of [waiter, admin]) await page.context().close();
});

test("Round sent, Rejected round: the Overview counts a round without a reload, and Reports keep why it came back", async ({
  browser,
}) => {
  // The three people of "Discounts this week", from their addresses.
  const admin = await tabletFor(browser, ADMIN, "198.51.100.195");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { beer, table } = await addMenuAndTable(admin);
  const waiter = await phoneFor(browser, WAITER, "198.51.100.196");
  const cashier = await tabletFor(browser, CASHIER, "198.51.100.197");
  const { id } = await send(waiter, "bills", { tableId: table.id });

  await openListening(admin, "/admin/today");
  const awaiting = admin
    .getByRole("region", { name: "Floor", exact: true })
    .getByText("Rounds awaiting the cashier", { exact: true })
    .locator("xpath=..");
  // No reload: `round.changed` reaches the Overview, which reads at most every 3 seconds (EPIC-07/D7).
  const expectAwaiting = (count: number) =>
    expect(awaiting).toHaveText(new RegExp(`^Rounds awaiting the cashier\\s*${count}$`), {
      timeout: 5_000,
    });
  await expectAwaiting(0);
  const round = await sendRound(waiter, id, [[beer, 1]]);
  await expectAwaiting(1);
  await send(cashier, `rounds/${round}/reject`, { reason: "item_unavailable" });
  await expectAwaiting(0);
  // Sent again, the round no longer says why it came back: only the log does.
  await send(waiter, `rounds/${round}/edit`);
  await send(waiter, `rounds/${round}/send`);
  await expectAwaiting(1);

  const { row } = await openExceptions(admin, "Rejected round", table.label);
  await expect(row).toContainText(`Rejected by ${CASHIER.name}`);
  await expect(row).toContainText("Reason: Item unavailable");
  await expect(row).toContainText(`Bill's owner: ${WAITER.name}`);
  await expect(row).not.toContainText("ETB");
  expect(await overflow(admin)).toBe(0);

  await closeDay(admin);
  for (const page of [cashier, waiter, admin]) await page.context().close();
});

test("admin voids a bill with a reason, and its table is free on the board", async ({
  browser,
}) => {
  const admin = await tabletFor(browser, ADMIN, "198.51.100.134");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 0 });
  const { beer, table } = await addMenuAndTable(admin);
  const waiter = await phoneFor(browser, WAITER, "198.51.100.135");
  const { id } = await send(waiter, "bills", { tableId: table.id });
  await send(admin, `rounds/${await sendRound(waiter, id, [[beer, 1]])}/approve`);
  await waiter.goto(`/floor/bills/${id}`);
  await expect(waiter.getByRole("region", { name: "Bill", exact: true })).toContainText(
    table.label,
  );
  await expect(waiter.getByRole("button", { name: "Void bill" })).toHaveCount(0);

  await admin.goto(`/floor/bills/${id}`);
  await admin.getByRole("button", { name: "Void bill" }).click();
  const sheet = admin.getByRole("dialog", { name: `Void the bill, ${table.label}?` });
  await expect(sheet).toContainText("This can't be undone.");
  await sheet.getByRole("button", { name: "Void this bill" }).click();
  await expect(sheet.getByText("Say why the bill is voided")).toBeVisible();
  // Nothing was sent without a reason.
  expect(await read(admin, `bills/${id}`)).toMatchObject({ status: "open" });
  await sheet.getByLabel("Reason").fill("Guests left before the beer came");
  expect(await overflow(admin)).toBe(0);
  await sheet.getByRole("button", { name: "Void this bill" }).click();
  // The page behind says what became of the bill.
  await expect(sheet).toHaveCount(0);
  await expect(admin.getByText(`Bill voided. ${table.label} is free.`)).toBeVisible();
  await expect(admin.getByText("This bill was voided.")).toBeVisible();
  await expect(admin.getByRole("button", { name: "Void bill" })).toHaveCount(0);

  // The waiter hears of it without a reload, and the beer is no longer made.
  await expect(waiter.getByText("This bill was voided.")).toBeVisible();
  const { queued } = await read<{ queued: object[] }>(admin, "stations/bar/tickets");
  expect(queued).toEqual([]);
  await waiter.getByRole("link", { name: "Back to the floor" }).click();
  await expect(tableOn(waiter, table.label)).toContainText("Free");

  await closeDay(admin);
  for (const page of [waiter, admin]) await page.context().close();
});

test("Drawer short: the day closes 150 ETB short once a note says why, and its record is kept", async ({
  browser,
}) => {
  const admin = await tabletFor(browser, ADMIN, "198.51.100.140");
  await closeDay(admin); // Left open when an earlier try failed.
  await send(admin, "day", { openingFloat: 200_000 });
  const { categoryId, table } = await addMenuAndTable(admin);
  const feast = await send<MenuItem>(admin, "menu/items", {
    categoryId,
    name: `Feast ${unique()}`,
    station: "kitchen",
    price: 1_040_000,
  });
  const waiter = await phoneFor(browser, WAITER, "198.51.100.141");
  const { id } = await send(waiter, "bills", { tableId: table.id });
  await send(admin, `rounds/${await sendRound(waiter, id, [[feast, 1]])}/approve`);
  await serveAll(admin, waiter, id);

  const cashier = await tabletFor(browser, CASHIER, "198.51.100.142");
  await cashier.goto("/cashier");
  await cashier
    .getByRole("region", { name: "Business day" })
    .getByRole("button", { name: "Close the day" })
    .click();
  const sheet = cashier.getByRole("dialog", { name: "Close the day" });
  // While a bill is open there is nothing to count yet.
  const stillOpen = sheet.getByRole("listitem");
  await expect(stillOpen).toContainText(table.label);
  await expect(stillOpen).toContainText(WAITER.name);
  await expect(stillOpen).toContainText("10,400.00 ETB");
  await expect(sheet.getByLabel("Counted cash (ETB)")).toHaveCount(0);
  expect(await overflow(cashier)).toBe(0);

  // No reload: the signal of the last payment brings the count in.
  const { parts } = await read<{ parts: { id: string }[] }>(waiter, `bills/${id}/payment`);
  await send(waiter, `bill-parts/${parts[0]!.id}/payments`, { entry: "counter", method: "cash" });
  await expect(sheet).toContainText("Expected cash12,400.00 ETB");
  await sheet.getByLabel("Counted cash (ETB)").fill("12,250");
  await expect(sheet).toContainText("Drawer150.00 ETB short");
  await expect(sheet).toContainText("Closing can't be undone");
  await sheet.getByRole("button", { name: "Close the day for good" }).click();
  await expect(sheet.getByText("The drawer is short: say why before closing")).toBeVisible();
  await expect(sheet.getByLabel("Note")).toBeFocused();
  // Nothing was sent without a note.
  expect(await read(cashier, "day")).not.toBeNull();
  expect(await overflow(cashier)).toBe(0);

  await sheet.getByLabel("Note").fill("Change given twice");
  await sheet.getByRole("button", { name: "Close the day for good" }).click();
  await expect(cashier).toHaveURL(/\/cashier\/days\/[^/]+$/);
  const record = cashier.getByRole("region", { name: "Closed day" });
  await expect(record).toContainText("Expected cash12,400.00 ETB");
  await expect(record).toContainText("Counted cash12,250.00 ETB");
  await expect(record).toContainText("Drawer150.00 ETB short");
  await expect(record).toContainText("Change given twice");
  await expect(record).toContainText(`by ${CASHIER.name}`);
  await expect(record.getByRole("row").filter({ hasText: "Cash" })).toContainText("10,400.00 ETB");
  expect(await overflow(cashier)).toBe(0);

  // The day is closed, and the next one can be opened.
  expect(await read(cashier, "day")).toBeNull();

  // "Day closed": the Overview keeps the closed day's figures (FEATURE-0707, task 7.1).
  await admin.goto("/admin/today");
  const overview = (name: string) => admin.getByRole("region", { name, exact: true });
  await expect(overview("Business day").getByText("Closed", { exact: true })).toBeVisible();
  await expect(overview("Business day")).toContainText(/Closed at .*\d\d:\d\d/);
  await expect(overview("Business day")).toContainText("12,400.00 ETB");
  await expect(overview("Kitchen")).toContainText("Revenue 10,400.00 ETB");
  for (const label of ["Open bills", "Open tabs", "Rounds awaiting the cashier"]) {
    await expect(
      overview("Floor").getByText(label, { exact: true }).locator("xpath=.."),
    ).toHaveText(new RegExp(`^${label}\\s*0$`));
  }
  expect(await overflow(admin)).toBe(0);
  // At desktop width too.
  await admin.setViewportSize({ width: 1280, height: 800 });
  await expect(overview("Business day").getByText("Closed", { exact: true })).toBeVisible();
  await expect(overview("Needs you")).toBeVisible();
  expect(await overflow(admin)).toBe(0);

  await cashier.getByRole("link", { name: "Back to the cashier's screen" }).click();
  await expect(cashier.getByLabel("Opening float (ETB)")).toBeVisible();

  for (const page of [cashier, waiter, admin]) await page.context().close();
});
