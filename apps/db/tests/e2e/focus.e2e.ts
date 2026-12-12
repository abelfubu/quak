/**
 * Focus + grid navigation workflows: real DOM focus, keyboard events,
 * and grid scrolling in Chromium.
 */
import { test, expect } from "@playwright/test";
import {
  connectToFixtureDb,
  installBackendMock,
  monacoInput,
  openQueryTab,
  runSql,
} from "./fixtures";

test.beforeEach(async ({ page }) => {
  await installBackendMock(page);
  await connectToFixtureDb(page);
  await openQueryTab(page);
});

test("results take focus; Escape/Cmd+1 return to the editor, Cmd+2 to results, Cmd+3 to the inspector", async ({
  page,
}) => {
  await runSql(page, "SELECT * FROM users;");
  const grid = page.locator(".data-grid");
  const editorInput = monacoInput(page);
  const inspector = page.locator("aside.inspector");

  // Running a query moves focus to the results grid.
  await expect(grid).toBeFocused();

  // Escape returns to the Monaco editor.
  await page.keyboard.press("Escape");
  await expect(editorInput).toBeFocused();

  // Cmd+2 returns to the results grid, Cmd+1 back to the editor.
  await page.keyboard.press("Meta+2");
  await expect(grid).toBeFocused();
  await page.keyboard.press("Meta+1");
  await expect(editorInput).toBeFocused();

  // Cmd+3 makes the inspector visible and focuses it; it shows the selected row.
  await page.keyboard.press("Meta+3");
  await expect(inspector).toBeVisible();
  await expect(inspector).toBeFocused();
  await expect(inspector).toContainText("ada@example.com");
});

test("p focuses row detail and Escape returns to the query editor", async ({ page }) => {
  await runSql(page, "SELECT * FROM users;");
  await expect(page.getByRole("grid")).toBeFocused();

  await page.keyboard.press("p");
  await expect(page.locator("aside.inspector")).toBeFocused();
  await expect(page.locator("aside.inspector")).toContainText("ada@example.com");

  await page.keyboard.press("p");
  await expect(page.locator("aside.inspector").locator("..")).toHaveCSS("flex", "0 0 0px");
  await expect(page.getByRole("grid")).toBeFocused();

  await page.keyboard.press("p");
  await expect(page.locator("aside.inspector")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(monacoInput(page)).toBeFocused();
});

test("j/k scroll the focused preview without changing the selected row", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  await runSql(page, "SELECT * FROM wide_table;");
  const grid = page.getByRole("grid");
  await expect(grid.locator('[data-cell="0:0"]')).toHaveClass(/data-grid-cell-active/);
  await page.keyboard.press("p");
  const inspector = page.locator("aside.inspector");
  const body = inspector.locator(".inspector-body");
  await expect(inspector).toBeFocused();
  await expect.poll(() => inspector.evaluate((element) => element.getBoundingClientRect().width)).toBe(320);
  await body.evaluate((element) => {
    element.style.flex = "0 0 120px";
    element.style.height = "120px";
  });
  await page.waitForTimeout(250);
  expect(await body.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);

  await page.keyboard.press("j");
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBe(40);
  await page.keyboard.press("j");
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBe(80);
  await expect(grid.locator('[data-cell="0:0"]')).toHaveClass(/data-grid-cell-active/);
  await page.keyboard.press("k");
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBe(40);
});

test("g/G vertical navigation keeps the first row below the sticky header", async ({ page }) => {
  await runSql(page, "SELECT * FROM many_users;");
  const grid = page.locator(".data-grid");
  await expect(grid).toBeFocused();

  await page.keyboard.press("Shift+G");
  await expect(grid.locator('[data-cell="59:0"]')).toHaveClass(/data-grid-cell-active/);
  await expect.poll(() => grid.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);

  await page.keyboard.press("g");
  const firstRow = grid.locator("tbody tr").first();
  await expect(grid.locator('[data-cell="0:0"]')).toHaveClass(/data-grid-cell-active/);
  await expect.poll(() => grid.evaluate((el) => el.scrollTop)).toBe(0);
  const headerBottom = await grid.locator("thead").evaluate((el) => el.getBoundingClientRect().bottom);
  const firstRowTop = await firstRow.evaluate((el) => el.getBoundingClientRect().top);
  expect(firstRowTop).toBeGreaterThanOrEqual(headerBottom - 1);
});

test("h/l horizontal grid navigation returns fully to the first data column", async ({ page }) => {
  // wide_table has 12 columns — the grid must scroll horizontally.
  const columnCount = 12;
  await runSql(page, "SELECT * FROM wide_table;");
  const grid = page.locator(".data-grid");
  await expect(grid).toBeFocused();

  for (let i = 0; i < columnCount - 1; i++) await page.keyboard.press("l");
  await expect(grid.locator(`[data-cell="0:${columnCount - 1}"]`)).toHaveClass(
    /data-grid-cell-active/,
  );
  await expect.poll(() => grid.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);

  for (let i = 0; i < columnCount - 1; i++) await page.keyboard.press("h");
  const firstCell = grid.locator('[data-cell="0:0"]');
  await expect(firstCell).toHaveClass(/data-grid-cell-active/);

  // Back at the first column the scroll position resets completely…
  await expect.poll(() => grid.evaluate((el) => el.scrollLeft)).toBe(0);
  // …and the cell is not hidden underneath the sticky row-number column.
  const rowNumberRight = await grid
    .locator("th.data-grid-row-number")
    .evaluate((el) => el.getBoundingClientRect().right);
  const firstCellLeft = await firstCell.evaluate((el) => el.getBoundingClientRect().left);
  expect(firstCellLeft).toBeGreaterThanOrEqual(rowNumberRight - 1);

  // Auto-repeat at the left boundary must not start another scroll cycle.
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("h");
    await expect.poll(() => grid.evaluate((el) => el.scrollLeft)).toBe(0);
  }
});

test("Ctrl+H focuses the contextual sidebar and Ctrl+L returns to the tab's main view", async ({ page }) => {
  // Chromium reserves Ctrl+L for its address bar. WKWebView delivers it.
  const pressMainShortcut = () => page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "l", ctrlKey: true, bubbles: true }));
  });
  const editor = monacoInput(page);
  await editor.focus();
  await page.keyboard.press("i");
  await expect(editor).toBeFocused();

  await page.keyboard.press("Control+H");
  await expect(page.locator(".saved-queries-sidebar:focus-within")).toBeVisible();
  await pressMainShortcut();
  await expect(editor).toBeFocused();
  await page.keyboard.press("Escape");

  await page.keyboard.press("Meta+P");
  const palette = page.getByRole("dialog", { name: "Command Palette" });
  await page.keyboard.press("Tab");
  await palette.getByRole("textbox", { name: "Search commands" }).fill("users");
  await page.keyboard.press("Enter");
  const grid = page.locator(".data-grid");
  await expect(grid).toBeVisible();
  await expect(grid).toBeFocused();
  await page.keyboard.press("Control+H");
  await expect(page.locator(".sexplorer .tree")).toBeFocused();
  await pressMainShortcut();
  await expect(grid).toBeFocused();
});
