import { expect, test } from "@playwright/test";
import { ADMIN } from "./support/accounts.ts";
import { signIn } from "./support/sign-in.ts";

// Until the venue API is built (EPIC-02) the screen has only sample data, and
// only when the app is built with this setting (ARCH-007 §9).
test.skip(process.env.NEXT_PUBLIC_API_MOCKS !== "1", "needs NEXT_PUBLIC_API_MOCKS=1");

test("admin adds a section with a table, and can't remove a table in use", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/admin/tables");

  await page.getByRole("button", { name: "Sections" }).click();
  const sections = page.getByRole("region", { name: "Sections" });
  await sections.getByLabel("New section").fill("Garden");
  await sections.getByRole("button", { name: "Add section" }).click();
  await expect(sections.getByText("Added Garden.")).toBeVisible();

  await page.getByRole("button", { name: "Add table" }).click();
  const add = page.getByRole("region", { name: "Add a table" });
  await add.getByLabel("Label").fill("G1");
  await add.getByLabel("Section").selectOption("Garden");
  await add.getByLabel("Seats").fill("4");
  await add.getByRole("button", { name: "Add table" }).click();
  await expect(page.getByRole("row", { name: /G1/ })).toContainText("Free");
  await expect(page.getByRole("rowheader", { name: /Garden/ })).toContainText("1 table");

  await page.getByRole("button", { name: "Edit V2" }).click();
  const edit = page.getByRole("region", { name: "Edit table V2" });
  await expect(edit.getByRole("button", { name: "Remove" })).toBeDisabled();
});
