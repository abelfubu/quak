import { expect, test } from "@playwright/test";
import { connectToFixtureDb, installBackendMock, invokeCalls, vimStatus } from "./fixtures";

test("table filter uses compact Monaco, Vim insert mode, and quoted column completions", async ({ page }) => {
  await installBackendMock(page);
  await connectToFixtureDb(page);
  await page.getByRole("treeitem", { name: /^orderItems/ }).dblclick();
  const grid = page.getByRole("grid");
  await expect(grid).toBeVisible();
  await grid.focus();

  await page.keyboard.press("/");
  const filter = page.locator(".table-where-field");
  const input = filter.locator("textarea.inputarea");
  await expect(input).toBeFocused();
  await expect(vimStatus(page)).toHaveText("INSERT");
  await expect(filter.locator(".sql-editor-compact")).toBeVisible();
  const editorBox = await filter.locator(".monaco-editor").boundingBox();
  const cursorBox = await filter.locator(".cursor").first().boundingBox();
  expect(cursorBox!.x - editorBox!.x).toBeGreaterThanOrEqual(8);

  await page.keyboard.type(" ");
  await page.keyboard.press("Meta+K");
  const suggest = filter.locator(".suggest-widget.visible");
  await expect(suggest).toContainText("displayName");
  await page.keyboard.press("Enter");
  await expect(filter.locator(".view-lines")).toContainText('"displayName"');
  expect(await invokeCalls(page, "run_query")).toHaveLength(1);

  await page.keyboard.type(" = 'Ada'");
  await page.keyboard.press("Meta+Enter");
  await expect(grid).toBeFocused();
  await expect(vimStatus(page)).toHaveText("NORMAL");
  const runs = await invokeCalls(page, "run_query");
  expect(runs.at(-1)?.args.sql).toContain('WHERE "displayName" = \'Ada\'');

  await page.keyboard.press("/");
  await expect(vimStatus(page)).toHaveText("INSERT");
  await page.keyboard.press("Escape");
  await expect(vimStatus(page)).toHaveText("NORMAL");
  await expect(input).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(grid).toBeFocused();
});
