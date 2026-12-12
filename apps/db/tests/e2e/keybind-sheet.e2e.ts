import { test, expect } from "@playwright/test";
import { connectToFixtureDb, installBackendMock, openQueryTab } from "./fixtures";

test("? opens live keybindings, filters and runs actions, including from Monaco", async ({ page }) => {
  await installBackendMock(page);
  await connectToFixtureDb(page);
  await page.keyboard.press("Shift+Slash");
  const sheet = page.getByRole("dialog", { name: "Keybindings" });
  await expect(sheet).toBeVisible();
  const search = page.getByPlaceholder("Filter keys…");
  await expect(search).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(sheet.getByRole("tab", { name: "Navigation" })).toHaveAttribute("aria-selected", "true");
  await expect(sheet.getByRole("tab", { name: "Navigation" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(sheet.getByRole("tab", { name: "Editing" })).toHaveAttribute("aria-selected", "true");
  await expect(sheet.getByRole("tab", { name: "Editing" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(sheet.getByRole("tab", { name: "Navigation" })).toHaveAttribute("aria-selected", "true");
  await search.fill("Cmd+P");
  await expect(sheet.getByRole("button", { name: /Open command palette/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(sheet).not.toBeVisible();
  await expect(page.getByRole("dialog", { name: "Command palette" })).toBeVisible();
  await page.keyboard.press("Escape");

  await openQueryTab(page);
  await expect(page.locator(".monaco-editor")).toBeVisible();
  await page.keyboard.type("?");
  await expect(page.getByRole("dialog", { name: "Keybindings" })).toBeVisible();
  await expect(page.getByPlaceholder("Filter keys…")).toBeFocused();
  await page.keyboard.press("Escape");

  await page.keyboard.press("i");
  await page.keyboard.type("SELECT 1");
  await page.keyboard.type("?");
  await expect(page.getByRole("dialog", { name: "Keybindings" })).toHaveCount(0);
  await expect(page.locator(".view-lines")).toContainText("SELECT 1?");

  await page.keyboard.press("Escape");
  await page.keyboard.type("gg0v$");
  await page.keyboard.type("?");
  await expect(page.getByRole("dialog", { name: "Keybindings" })).toBeVisible();
  await expect(page.locator(".view-lines")).toContainText("SELECT 1?");
});
