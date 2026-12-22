import { expect, type Page } from "@playwright/test";
import type { E2eAccount } from "./accounts.ts";

/** Signs in through the sign-in screen and waits until the browser has left it. */
export async function signIn(
  page: Page,
  { email, password }: Pick<E2eAccount, "email" | "password">,
) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/sign-in$/);
}
