import { test, expect } from "@playwright/test";
import { connectToFixtureDb, connectViaManager, enterVimInsert, installBackendMock, openQueryTab } from "./fixtures";

test("palette scopes, searches and opens a table; Tab changes scope", async ({ page }) => {
  await installBackendMock(page);
  await connectToFixtureDb(page);
  await page.keyboard.press("Meta+P");

  const dialog = page.getByRole("dialog", { name: "Command Palette" });
  await expect(dialog).toBeVisible();
  const search = dialog.getByRole("textbox", { name: "Search commands" });
  await expect(search).toBeFocused();
  await expect(dialog.locator(".modal-header")).toHaveCount(0);
  await expect(dialog.locator(".palette-item-main svg.icon").first()).toBeVisible();
  await expect(dialog).not.toContainText("table_rows");
  await expect(dialog).not.toContainText("bolt");
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Tables", exact: true })).toHaveAttribute("aria-pressed", "true");
  await search.fill("orders");
  await expect(dialog.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Enter");

  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole("tab", { name: /^orders/ })).toHaveAttribute("aria-selected", "true");
});

test("palette switches and persists themes; Cmd+P opens it from Monaco", async ({ page }) => {
  await installBackendMock(page);
  await connectToFixtureDb(page);
  await page.keyboard.press("Meta+P");
  const dialog = page.getByRole("dialog", { name: "Command Palette" });
  await dialog.getByRole("button", { name: "Themes", exact: true }).click();
  await dialog.getByRole("option", { name: /Theme: GitHub Light/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await connectViaManager(page);

  await openQueryTab(page);
  await enterVimInsert(page);
  await page.keyboard.press("Meta+P");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(page.locator(".monaco-editor textarea")).toBeFocused();
});
