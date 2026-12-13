import { test, expect } from "./fixtures";

test("sync, open, and copy report successful actions", async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await page.getByRole("option", { name: /Add the shared command palette/ }).click();
  await page.getByRole("button", { name: /Copy URL/ }).click();
  await expect(page.locator(".toast-message").filter({ hasText: "Pull-request URL copied" })).toBeVisible();
  await page.keyboard.press("r");
  await expect(page.locator(".toast-message").filter({ hasText: "Pull requests synced" })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.locator(".toast-message").filter({ hasText: "Opened quak/suite#1" })).toBeVisible();
});

test("sync, browser, and clipboard failures produce error toasts", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("option", { name: /Add the shared command palette/ }).click();
  await page.evaluate(() => { (window as any).__GH_FAIL_SYNC__ = true; });
  await page.keyboard.press("r");
  await expect(page.locator(".toast-message").filter({ hasText: "GitHub sync failed: GitHub search failed" })).toBeVisible();
  await page.evaluate(() => { (window as any).__GH_FAIL_SYNC__ = false; (window as any).__GH_FAIL_OPEN__ = true; });
  await page.keyboard.press("Enter");
  await expect(page.locator(".toast-message").filter({ hasText: "Could not open pull request: Could not open browser" })).toBeVisible();
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error("Clipboard denied")); });
  await page.keyboard.press("y");
  await expect(page.locator(".toast-message").filter({ hasText: "Could not copy URL: Clipboard denied" })).toBeVisible();
});
