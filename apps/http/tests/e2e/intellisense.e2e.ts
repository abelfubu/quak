import { expect, test } from "@playwright/test";

test("shows unresolved-variable diagnostics", async ({ page }) => {
  await page.goto("/");
  const editor = page.locator(".http-monaco textarea");
  await editor.focus();
  await page.locator(".http-monaco .view-line").last().click();
  await page.keyboard.press("i");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("X-Test: {{missing}}");
  await expect(page.locator(".http-monaco .squiggly-warning")).toBeVisible();
});
