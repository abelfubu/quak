import { expect, test } from "@playwright/test";
import { connectToFixtureDb, enterVimInsert, installBackendMock, openQueryTab } from "./fixtures";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

test("yc copies the active cell in tables and query results", async ({ page }) => {
  await installBackendMock(page);
  await connectToFixtureDb(page);
  await page.getByRole("treeitem", { name: /^users/ }).dblclick();
  const table = page.getByRole("grid");
  await expect(table).toBeVisible();
  await table.focus();
  await page.keyboard.press("l");
  await page.keyboard.press("l");
  await expect(page.getByRole("button", { name: /Copy cell/ })).toBeVisible();
  await page.keyboard.press("y");
  await page.keyboard.press("c");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("ada@example.com");

  await openQueryTab(page);
  await enterVimInsert(page);
  await page.keyboard.type("SELECT * FROM users;");
  await page.keyboard.press("Meta+Enter");
  const results = page.getByRole("grid");
  await expect(results).toBeVisible();
  await results.focus();
  await page.keyboard.press("l");
  await page.keyboard.press("l");
  await page.keyboard.press("y");
  await page.keyboard.press("c");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("ada@example.com");
});
