import { expect, test } from "@playwright/test";

test("moves between request tabs with Shift+H and Shift+L", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("img", { name: "quak" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "login.http" })).toBeVisible();
  await expect(page.locator(".http-file-scroll")).toContainText("multi.http");
  await page.getByRole("textbox", { name: "Filter files…" }).fill("multi.http");
  await page.getByRole("button", { name: "multi.http", exact: true }).click();
  await expect(page.getByRole("tab", { name: "multi.http" })).toHaveAttribute("aria-selected", "true");
  await page.locator(".http-monaco textarea").focus();
  await page.keyboard.press("Escape");
  await expect(page.locator(".http-vim-status")).toContainText("NORMAL");
  await page.keyboard.press("Shift+h");
  await expect(page.getByRole("tab", { name: "login.http" })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Shift+l");
  await expect(page.getByRole("tab", { name: "multi.http" })).toHaveAttribute("aria-selected", "true");
});
