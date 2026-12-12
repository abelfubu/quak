import { test, expect } from "@playwright/test";
import { connectToFixtureDb, installBackendMock, openQueryTab } from "./fixtures";

test("Shift+H/L switch table and query tabs without stealing insert-mode letters", async ({ page }) => {
  await installBackendMock(page);
  await connectToFixtureDb(page);
  const users = page.getByRole("treeitem", { name: /^users/ });
  await users.dblclick();
  await expect(page.getByRole("grid")).toBeVisible();
  const tableTab = page.getByRole("tab", { name: /^public\.users/ });

  await openQueryTab(page);
  const queryTab = page.getByRole("tab", { name: /^Query \d+/ });
  await expect(page.locator(".monaco-editor")).toBeVisible();
  await expect(queryTab).toHaveAttribute("aria-selected", "true");

  await page.keyboard.press("Shift+H");
  await expect(tableTab).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tablist", { name: "Open editors" })).toBeVisible();
  await expect(tableTab).toBeVisible();
  await expect(page.getByRole("grid")).toBeVisible();
  await page.keyboard.press("Shift+L");
  await expect(queryTab).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tablist", { name: "Open editors" })).toBeVisible();
  await expect(queryTab).toBeVisible();
  await expect(page.locator(".monaco-editor")).toBeVisible();

  await page.keyboard.press("i");
  await page.keyboard.type("HL");
  await expect(queryTab).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".view-lines")).toContainText("HL");

  await page.keyboard.press("Meta+W");
  await expect(queryTab).toHaveCount(0);
  await expect(tableTab).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".saved-queries-sidebar")).toHaveCount(0);
  await expect(page.getByPlaceholder("Filter tables...")).toBeVisible();
  await page.keyboard.press("Meta+Shift+B");
  await expect(page.locator(".saved-queries-sidebar")).toHaveCount(0);
  await expect(page.locator(".sexplorer .tree")).toBeFocused();

  await page.getByRole("button", { name: "Close public.users" }).click();
  await expect(page.getByRole("tablist", { name: "Open editors" })).toHaveCount(0);
  await page.keyboard.press("Meta+Shift+B");
  await expect(page.locator(".saved-queries-sidebar")).toHaveCount(0);
  await expect(page.locator(".sexplorer")).toBeVisible();
});

test("the tab strip stays visible after returning from pending edits to a table", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  await installBackendMock(page);
  await connectToFixtureDb(page);
  await page.getByRole("treeitem", { name: /^users/ }).dblclick();
  const grid = page.getByRole("grid");
  await expect(grid).toBeVisible();
  await grid.focus();
  await page.keyboard.press("l");
  await page.keyboard.press("i");
  await grid.getByRole("textbox").fill("changed@example.com");
  await page.keyboard.press("Enter");
  await page.keyboard.press("c");
  await expect(page.getByRole("region", { name: "Pending edits review" })).toBeVisible();

  await page.keyboard.press("Shift+H");
  const tabs = page.getByRole("tablist", { name: "Open editors" });
  await expect(tabs).toBeVisible();
  await expect(page.getByRole("tab", { name: /^public\.users/ }).first()).toBeVisible();
  expect((await page.locator(".editor-tabs").boundingBox())?.height).toBe(38);
  await expect(grid).toBeVisible();
});

test("discarding the last pending edit notifies and closes its review tab", async ({ page }) => {
  await installBackendMock(page);
  await connectToFixtureDb(page);
  await page.getByRole("treeitem", { name: /^users/ }).dblclick();
  const grid = page.getByRole("grid");
  await expect(grid).toBeVisible();
  await grid.focus();
  await page.keyboard.press("l");
  await page.keyboard.press("l");
  await page.keyboard.press("l");
  await page.keyboard.press("i");
  await grid.getByRole("textbox").fill("discard@example.com");
  await page.keyboard.press("Enter");
  await page.keyboard.press("c");
  await expect(page.getByRole("region", { name: "Pending edits review" })).toBeVisible();

  await page.getByRole("button", { name: /Discard/ }).click();
  await expect(page.getByRole("region", { name: "Pending edits review" })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: /Pending edits/ })).toHaveCount(0);
  await expect(page.locator(".toast")).toContainText("Discarded users.email");
  await expect(page.getByRole("tab", { name: /^public\.users/ }).first()).toHaveAttribute("aria-selected", "true");
});
