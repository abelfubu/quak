import { expect, test } from "@playwright/test";

test("opens settings and history with keyboard shortcuts", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Control+,");
  await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+Shift+H");
  await expect(page.getByRole("dialog", { name: "Request history" })).toBeVisible();
});
