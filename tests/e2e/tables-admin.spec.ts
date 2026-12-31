import { expect, type Locator, type Page } from "@playwright/test";
import { decodeQR } from "qr/decode.js";
import { ADMIN, temporaryWaiter } from "./support/accounts.ts";
import { signIn } from "./support/sign-in.ts";
import { test } from "./support/tables-lock.ts";

/**
 * The admin tables screen (FEATURE-0208, task 8.2) and the tables' QR codes
 * (FEATURE-0811, task 11.2) at desktop width, in the
 * desktop project only (`playwright.config.ts`). Each test adds its own
 * section and tables. Its sign-ins come from their own address, so they do
 * not use up the desktop project's sign-in limit (ARCH-006 §2).
 */
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.43" } });

const unique = () => `${Date.now() % 1e6}-${Math.floor(Math.random() * 1e4)}`;

/** Adds a section with these tables, and leaves "Add a table" open. */
async function addSection(page: Page, section: string, labels: string[]) {
  await signIn(page, ADMIN);
  await page.goto("/admin/tables");
  await page.getByRole("button", { name: "Sections", exact: true }).click();
  const sections = page.getByRole("region", { name: "Sections" });
  await sections.getByLabel("New section").fill(section);
  await sections.getByRole("button", { name: "Add section" }).click();
  await expect(sections.getByText(`Added ${section}.`)).toBeVisible();

  await page.getByRole("button", { name: "Add table" }).click();
  const add = page.getByRole("region", { name: "Add a table" });
  await add.getByLabel("Section").selectOption(section);
  await add.getByLabel("Seats").fill("4");
  for (const label of labels) {
    await add.getByLabel("Label").fill(label);
    await add.getByRole("button", { name: "Add table" }).click();
    await expect(add.getByText(`Added ${label}.`)).toBeVisible();
  }
}

test("admin adds a section with a table, and removes both", async ({ page }) => {
  const id = unique();
  const [garden, table] = [`Garden ${id}`, `G${id}`];
  await addSection(page, garden, [table]);
  await expect(page.getByRole("rowheader", { name: garden })).toContainText("1 table");

  await page.getByRole("button", { name: "Sections", exact: true }).click();
  const sections = page.getByRole("region", { name: "Sections" });
  await sections.getByRole("button", { name: `Edit ${garden}` }).click();
  await sections.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(sections.getByText(/still has 1 table/)).toBeVisible();

  await page.getByRole("button", { name: `Edit ${table}` }).click();
  const edit = page.getByRole("region", { name: `Edit table ${table}` });
  await edit.getByRole("button", { name: "Remove" }).click();
  await edit.getByRole("button", { name: `Remove table ${table}` }).click();
  await expect(page.getByRole("button", { name: `Edit ${table}` })).toBeHidden();

  await page.getByRole("button", { name: "Sections", exact: true }).click();
  await sections.getByRole("button", { name: `Edit ${garden}` }).click();
  await sections.getByRole("button", { name: "Remove", exact: true }).click();
  await sections.getByRole("button", { name: `Remove ${garden}` }).click();
  await expect(page.getByRole("rowheader", { name: garden })).toBeHidden();
});

test.describe(() => {
  // It gives every table a waiter, those of other specs too.
  test.beforeEach(({ tablesHeld }) => tablesHeld);

  test("admin chooses a waiter for a table, then shares every table evenly", async ({ page }) => {
    const id = unique();
    const [first, second] = [`S${id}`, `S${id}b`];
    await addSection(page, `Terrace ${id}`, [first, second]);

    const waiter = page.getByLabel(`Waiter for ${first}`, { exact: true });
    await waiter.selectOption(temporaryWaiter("phone").name);
    await page.getByRole("button", { name: "Share evenly" }).click();
    const share = page.getByRole("region", { name: "Share evenly" });
    // Read from the saved tables, so the choice was saved.
    await expect(
      share.getByText(temporaryWaiter("phone").name).locator("xpath=ancestor::div[1]"),
    ).toContainText(first);

    await share.getByRole("button", { name: "Share tables" }).click();
    await expect(share.getByText("Tables shared")).toBeVisible();
    await page.reload();
    await expect(waiter).not.toHaveValue("");
    await expect(page.getByLabel(`Waiter for ${second}`)).not.toHaveValue("");
  });
});

test.describe("QR codes", () => {
  test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.189" } });
  // Its tables stay as they are until the test ends.
  test.beforeEach(({ tablesHeld }) => tablesHeld);

  const OUT_OF_DATE = "This QR code is out of date. Please ask a member of staff.";
  let guest: Page;
  test.beforeEach(async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 375, height: 812 },
      extraHTTPHeaders: { "x-forwarded-for": "198.51.100.229" },
    });
    guest = await context.newPage();
  });
  test.afterEach(() => guest.context().close());

  const codeOf = (page: Page, label: string) =>
    page.getByRole("img", { name: `QR code for table ${label}`, exact: true });
  const callButton = () => guest.getByRole("button", { name: "Call waiter" });

  /** What a phone reads from the code: the picture's own dots, given to a QR reader. */
  async function scan(code: Locator): Promise<string> {
    const dots = await code.evaluate((image: HTMLImageElement) => {
      const width = 600;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = width;
      const context = canvas.getContext("2d")!;
      context.fillStyle = "white";
      context.fillRect(0, 0, width, width);
      context.drawImage(image, 0, 0, width, width);
      return { width, data: [...context.getImageData(0, 0, width, width).data] };
    });
    return decodeQR({ width: dots.width, height: dots.width, data: Uint8Array.from(dots.data) });
  }

  async function expectTablePage(link: string, label: string) {
    await guest.goto(link);
    await expect(
      guest.getByRole("heading", { level: 1, name: `Table ${label}`, exact: true }),
    ).toBeVisible();
    await expect(callButton()).toBeVisible();
  }

  test("Print a table's QR code: each opens the page of the table it names", async ({
    page,
    baseURL,
  }) => {
    const id = unique();
    // The second is as long as a label may be.
    const labels = [`Q${id}`, `W${id}`.padEnd(20, "W")];
    await addSection(page, `Patio ${id}`, labels);
    await page.getByRole("link", { name: "Print all codes" }).click();
    const sheet = page.getByRole("region", { name: "Codes to print" });

    const links: string[] = [];
    for (const label of labels) {
      const card = sheet.getByRole("figure").filter({ has: codeOf(page, label) });
      await expect(card.getByText(`Table ${label}`, { exact: true })).toBeVisible();
      await expect(card.getByText("Scan to see the menu and call a waiter")).toBeVisible();
      const link = await scan(codeOf(page, label));
      expect(link.startsWith(`${baseURL}/t/`)).toBe(true);
      links.push(link);
      await expectTablePage(link, label);
    }
    expect(new Set(links).size).toBe(labels.length);

    // On paper: the codes and nothing else, black on white under the dark theme too.
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
    await page.emulateMedia({ media: "print" });
    await expect(codeOf(page, labels[0]!)).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Screens" })).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(0);
    await expect(page.getByRole("button")).toHaveCount(0);
    for (const label of labels) {
      const name = sheet.getByText(`Table ${label}`, { exact: true });
      await expect(name).toHaveCSS("color", "rgb(0, 0, 0)");
      const card = sheet.getByRole("figure").filter({ has: codeOf(page, label) });
      await expect(card).toHaveCSS("background-color", "rgb(255, 255, 255)");
      expect(await name.evaluate((text) => text.scrollWidth <= text.clientWidth)).toBe(true);
    }
  });

  test("Old QR after replacement: the old link offers no call, the new one does", async ({
    page,
  }) => {
    const id = unique();
    const label = `R${id}`;
    await addSection(page, `Court ${id}`, [label]);
    await page.getByRole("link", { name: `QR code for ${label}`, exact: true }).click();
    const old = await scan(codeOf(page, label));
    await expectTablePage(old, label);

    await page.getByRole("button", { name: "Replace code" }).click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByText(`The printed code for ${label} will stop working. Replace it?`),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Replace it" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText(`${label} has a new code. Print it`)).toBeVisible();
    // The old drawing is taken away at once, so what is there is the new one.
    const fresh = await scan(codeOf(page, label));
    expect(fresh).not.toBe(old);

    await guest.goto(old);
    await expect(guest.getByRole("heading", { level: 1, name: "Menu", exact: true })).toBeVisible();
    await expect(guest.getByText(OUT_OF_DATE)).toBeVisible();
    await expect(callButton()).toHaveCount(0);
    await expectTablePage(fresh, label);

    // The table has a new version since; its next edit is not refused.
    await page.getByRole("link", { name: "Back to tables" }).click();
    await page.getByRole("button", { name: `Edit ${label}`, exact: true }).click();
    const edit = page.getByRole("region", { name: `Edit table ${label}` });
    await edit.getByLabel("Seats").fill("6");
    await edit.getByRole("button", { name: "Save table" }).click();
    await expect(edit.getByText("Saved")).toBeVisible();
  });
});
