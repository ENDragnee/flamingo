import { expect, type Page } from "@playwright/test";
import { ADMIN, temporaryWaiter } from "./support/accounts.ts";
import { signIn } from "./support/sign-in.ts";
import { test } from "./support/tables-lock.ts";

/**
 * The admin tables screen (FEATURE-0208, task 8.2) at desktop width, in the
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
