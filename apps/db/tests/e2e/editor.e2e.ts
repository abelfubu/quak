/**
 * Editor workflows: real Monaco + monaco-vim in Chromium.
 * Covers: Cmd+T tab creation, Vim insert mode, Cmd+Enter execution,
 * and Cmd+K completion inside (and outside) the editor.
 */
import { test, expect } from "@playwright/test";
import {
  connectToFixtureDb,
  enterVimInsert,
  installBackendMock,
  invokeCalls,
  openQueryTab,
  runSql,
  vimStatus,
} from "./fixtures";

test.beforeEach(async ({ page }) => {
  await installBackendMock(page);
  await connectToFixtureDb(page);
  await openQueryTab(page);
});

test("Cmd+T opens a real Monaco editor where Vim enters and leaves insert mode", async ({ page }) => {
  // monaco-vim starts in normal mode; "i" enters insert mode.
  await enterVimInsert(page);
  await expect(page.locator(".sql-editor-vim-source")).toBeHidden();
  await page.keyboard.type("SELECT 1");
  await page.keyboard.press("Escape");
  await expect(vimStatus(page)).toHaveText("NORMAL");
  const mode = page.locator(".mode-pill");
  const footerBox = (await page.locator(".statusbar").boundingBox())!;
  const modeBox = (await mode.boundingBox())!;
  expect(modeBox.x).toBe(footerBox.x);
  expect(modeBox.y).toBe(footerBox.y + 1);
  expect(modeBox.height).toBe(footerBox.height - 1);
  await expect(mode).toHaveCSS("border-radius", "0px");
  const normalWidth = (await mode.boundingBox())!.width;
  expect(normalWidth).toBe(96);
  await page.keyboard.press("i");
  await expect(mode).toHaveText("INSERT");
  expect((await mode.boundingBox())!.width).toBe(normalWidth);
  await page.keyboard.press("Escape");
  await page.keyboard.press("v");
  await expect(mode).toHaveText("VISUAL");
  expect((await mode.boundingBox())!.width).toBe(normalWidth);
  await page.keyboard.press("Escape");
  await expect(mode).toHaveText("NORMAL");
  await expect(page.locator(".monaco-editor .view-lines").first()).toContainText("SELECT 1");
});

test("closing an unsaved query asks for confirmation before removing the tab", async ({ page }) => {
  await enterVimInsert(page);
  await page.keyboard.type("SELECT 42");
  await expect(page.locator(".context-tab-dirty")).toBeVisible();
  await page.locator(".context-tab-close").click();
  const dialog = page.getByRole("dialog", { name: "Close unsaved query?" });
  await expect(dialog).toBeVisible();
 await expect(dialog.getByRole("button", { name: /Close without saving/ })).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(page.locator(".context-tab")).toHaveCount(1);
  await dialog.getByRole("button", { name: /Cancel/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".context-tab")).toHaveCount(1);

  await page.locator(".context-tab-close").click();
  await dialog.getByRole("button", { name: /Close without saving/ }).click();
  await expect(page.locator(".context-tab")).toHaveCount(0);
});

test("closing a clean query does not show a confirmation", async ({ page }) => {
  await page.locator(".context-tab-close").click();
  await expect(page.locator(".context-tab")).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Close unsaved query?" })).toHaveCount(0);
});

test("Cmd+Enter runs only the statement under the cursor when there is no selection", async ({ page }) => {
  await enterVimInsert(page);
  await page.keyboard.press("Meta+A");
  await page.keyboard.type("SELECT 1;\nSELECT * FROM users;");
  await page.keyboard.press("Meta+Enter");
  await expect(page.getByRole("grid")).toBeVisible();
  let runs = await invokeCalls(page, "run_query");
  expect(runs.map((call) => call.args.sql)).toEqual(["SELECT * FROM users;"]);

  await page.keyboard.press("Meta+1");
  await page.keyboard.press("Escape");
  await page.keyboard.type("gg");
  await page.keyboard.press("Meta+Enter");
  runs = await invokeCalls(page, "run_query");
  expect(runs.map((call) => call.args.sql)).toEqual(["SELECT * FROM users;", "SELECT 1;"]);
});

test("selection overrides the cursor statement for run and explain", async ({ page }) => {
  await enterVimInsert(page);
  await page.keyboard.press("Meta+A");
  await page.keyboard.type("SELECT 1;\nSELECT * FROM users;");
  await page.keyboard.press("Escape");
  await page.keyboard.type("gg0v$y");
  await page.keyboard.press("Meta+Enter");
  await expect(page.getByRole("grid")).toBeVisible();
  await page.keyboard.press("Meta+1");
  await page.keyboard.press("Meta+E");
  await expect(page.locator(".query-plan")).toBeVisible();
  await expect(page.locator(".query-plan")).toContainText("Seq Scan");

  const runs = await invokeCalls(page, "run_query");
  const explains = await invokeCalls(page, "explain");
  expect(runs.map((call) => call.args.sql)).toEqual(["SELECT 1;"]);
  expect(explains.map((call) => call.args.sql)).toEqual(["SELECT 1;"]);
});

test("primary action keycaps inherit the button's inverted contrast", async ({ page }) => {
  const run = page.getByRole("button", { name: /Run query/ });
  const keycap = run.locator("kbd").first();
  await expect(keycap).toBeVisible();
  expect(await keycap.evaluate((element) => getComputedStyle(element).color)).toBe(
    await run.evaluate((element) => getComputedStyle(element).color),
  );
  await expect(keycap).toHaveCSS("border-bottom-width", "1px");
  await expect(keycap).toHaveCSS("border-radius", "2px");
});

test("typing SQL then Cmd+Enter invokes run_query with the SQL and shows results", async ({ page }) => {
  const grid = await runSql(page, "SELECT * FROM users;");

  // The mocked backend received the exact editor text.
  const runs = await invokeCalls(page, "run_query");
  expect(runs).toHaveLength(1);
  expect(runs[0].args.sql).toBe("SELECT * FROM users;");
  expect(runs[0].args.limit).toBe(250);

  // Mocked rows render in the real grid.
  await expect(grid.getByText("ada@example.com")).toBeVisible();
  await expect(grid.getByText("Grace Hopper")).toBeVisible();
  await expect(grid).toHaveAttribute("aria-rowcount", "3");
  await expect(page.locator(".query-results-header")).toContainText("3 rows");
});

test("query results keep keyboard navigation after Monaco execution", async ({ page }) => {
  const grid = await runSql(page, "SELECT * FROM users;");
  await expect(grid).toBeFocused();
  await expect(grid.locator("tbody tr").nth(0)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("j");
  await expect(grid.locator("tbody tr").nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("l");
  await expect(grid.locator("[data-cell='1:1']")).toHaveClass(/data-grid-cell-active/);
  await page.keyboard.press("k");
  await expect(grid.locator("tbody tr").nth(0)).toHaveAttribute("aria-selected", "true");
  await expect(grid).toBeFocused();
});

test("query results restore the active cell when a query returns new rows", async ({ page }) => {
  const grid = await runSql(page, "SELECT * FROM users;");
  await page.keyboard.press("j");
  await expect(grid.locator("tbody tr").nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Meta+1");
  await page.keyboard.press("Meta+Enter");
  await expect(grid).toBeFocused();
  await expect(grid.locator("tbody tr").nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(grid.locator("[data-cell='1:0']")).toHaveClass(/data-grid-cell-active/);
});

test("query results support arrow navigation after Monaco execution", async ({ page }) => {
  const grid = await runSql(page, "SELECT * FROM users;");
  await expect(grid).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(grid.locator("tbody tr").nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowRight");
  await expect(grid.locator("[data-cell='1:1']")).toHaveClass(/data-grid-cell-active/);
  await page.keyboard.press("ArrowUp");
  await expect(grid.locator("tbody tr").nth(0)).toHaveAttribute("aria-selected", "true");
  await expect(grid).toBeFocused();
});

test("Cmd+K opens Monaco completion inside the editor", async ({ page }) => {
  await enterVimInsert(page);
  // A trailing space starts a new token; otherwise Monaco filters columns by "users".
  await page.keyboard.type("SELECT * FROM users ");
  await page.keyboard.press("Meta+K");

  const suggest = page.locator(".monaco-editor .suggest-widget.visible");
  await expect(suggest).toBeVisible();
  // Column completions come from the mocked list_columns backend call.
  await expect(suggest).toContainText("email");
  const columnCalls = await invokeCalls(page, "list_columns");
  expect(columnCalls.some((call) => call.args.table === "users")).toBe(true);
});

test("schema completions quote mixed-case tables and columns without rewriting input", async ({ page }) => {
  await enterVimInsert(page);
  await page.keyboard.type("SELECT * FROM ");
  await page.keyboard.press("Meta+K");
  let suggest = page.locator(".monaco-editor .suggest-widget.visible");
  await expect(suggest).toContainText("orderItems");
  await suggest.locator(".monaco-list-row").filter({ hasText: "orderItems" }).click();
  await expect(page.locator(".view-lines")).toContainText('"orderItems"');

  await page.keyboard.type(" WHERE ");
  await page.keyboard.press("Meta+K");
  suggest = page.locator(".monaco-editor .suggest-widget.visible");
  await expect(suggest).toContainText("displayName");
  await suggest.locator(".monaco-list-row").filter({ hasText: "displayName" }).click();
  await expect(page.locator(".view-lines")).toContainText('WHERE "displayName"');
  const columnCalls = await invokeCalls(page, "list_columns");
  expect(columnCalls.some((call) => call.args.table === "orderItems")).toBe(true);
});

test("Cmd+P opens the command palette outside the editor", async ({ page }) => {
  // Move focus out of the editor into the results grid.
  await runSql(page, "SELECT * FROM users;");
  await expect(page.getByRole("grid")).toBeFocused();
  await page.keyboard.press("Meta+P");
  await expect(page.getByRole("dialog", { name: /command palette/i })).toBeVisible();
});
