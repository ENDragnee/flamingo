import { expect, test } from "@playwright/test";

test("the API answers its health check", async ({ request }) => {
  const response = await request.get("/api/v1/health");
  expect(response.ok()).toBe(true);
  expect(await response.json()).toMatchObject({ data: { status: "ok" } });
});

test("the home page renders and fits the screen", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Flamingo");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  // Nothing is wider than the viewport: no sideways scrolling on a phone.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
});
