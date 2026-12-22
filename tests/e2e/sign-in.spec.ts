import { expect, test } from "@playwright/test";
import { ADMIN } from "./support/accounts.ts";

/**
 * Staff sign-in (FEATURE-0102, task 2.6), at phone, tablet and desktop width,
 * with the accounts the end-to-end database is seeded with.
 */

test("the sign-in page fits the screen and labels its fields", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(page).toHaveTitle("Sign in · Flamingo");
  await expect(page.getByRole("heading", { level: 1, name: "Staff sign in" })).toBeVisible();
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Show password" })).toBeVisible();

  // The button is a comfortable target on a phone (44 px or more).
  const button = await page.getByRole("button", { name: "Sign in" }).boundingBox();
  expect(button?.height).toBeGreaterThanOrEqual(44);

  // Nothing is wider than the viewport: no sideways scrolling on a phone.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
});

test("wrong credentials show one message and keep what was typed", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill("nobody@flamingo.test");
  await page.getByLabel("Password", { exact: true }).fill("not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();

  // The form's own message; Next's route announcer is an alert too.
  await expect(page.locator("#sign-in-error")).toHaveText("Email or password is incorrect");
  await expect(page.getByLabel("Email")).toHaveValue("nobody@flamingo.test");
  await expect(page.getByLabel("Password", { exact: true })).toHaveValue("not-the-password");
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("the correct password lands on the role's first screen", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(ADMIN.email);
  await page.getByLabel("Password", { exact: true }).fill(ADMIN.password);
  await page.getByRole("button", { name: "Sign in" }).click();

  // Admin's first screen in the permission catalog (EPIC-01/D4).
  await expect(page).toHaveURL(/\/admin\/staff$/);
});
