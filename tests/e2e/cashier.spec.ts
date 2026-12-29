import { expect, test, type Browser, type Page } from "@playwright/test";
import { ADMIN, BARTENDER, CASHIER, KITCHEN, type E2eAccount } from "./support/accounts.ts";
import { signIn } from "./support/sign-in.ts";

/**
 * The cashier's screen at tablet width: "Open the day" (FEATURE-0302, task
 * 2.5) and the approval queue (FEATURE-0304, task 4.5). Then the station
 * screens those rounds go to (FEATURE-0305, task 5.6): the venue has one
 * business day at a time, so every test that needs one is here. They run in
 * one project only, one after the other, and each closes the day it opened. Each browser signs in from
 * its own address, so these use up no other spec's sign-in limit.
 */
test.describe.configure({ mode: "default" });

const unique = () => `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

async function tabletFor(browser: Browser, account: E2eAccount, address: string): Promise<Page> {
  const { baseURL, viewport } = test.info().project.use;
  const context = await browser.newContext({
    baseURL,
    viewport: viewport ?? null,
    extraHTTPHeaders: { "x-forwarded-for": address },
  });
  const page = await context.newPage();
  await signIn(page, account);
  return page;
}

/** Writes through the API as the signed-in person, and returns the answer's data. */
async function send<T = { id: string }>(page: Page, path: string, body?: object): Promise<T> {
  return page.evaluate(
    async ([url, json]) => {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
        ...(json === null ? {} : { body: json }),
      });
      if (!response.ok) throw new Error(`${url} answered ${response.status}`);
      return ((await response.json()) as { data: T }).data;
    },
    [`/api/v1/${path}`, body ? JSON.stringify(body) : null] as const,
  );
}

/**
 * Closes the day through the API if one is open, with the cash it expects.
 * Bills still open are voided first, which takes admin.
 */
async function closeDay(page: Page) {
  const read = <T>(path: string) =>
    page.evaluate(
      async (url) => ((await (await fetch(url)).json()) as { data: T }).data,
      `/api/v1/${path}`,
    );
  if (!(await read("day"))) return;
  const { openBills, expectedCash } = await read<{
    openBills: { id: string }[];
    expectedCash: number;
  }>("day/close");
  for (const { id } of openBills) await send(page, `bills/${id}/void`, { reason: "Test bill" });
  await send(page, "day/close", { countedCash: expectedCash });
}

test("the cashier opens the day, and a second open day is refused", async ({ browser }, info) => {
  test.skip(info.project.name !== "tablet", "The cashier's screen is used at tablet width");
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
  return { beer, tibs, table: { id: table.id, label } };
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

test("two rounds wait, the older first, and the cashier decides them", async ({
  browser,
}, info) => {
  test.skip(info.project.name !== "tablet", "The cashier's screen is used at tablet width");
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

test("the bar and the kitchen each prepare their own tickets", async ({ browser }, info) => {
  test.skip(info.project.name !== "tablet", "Station screens are used at tablet width");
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
