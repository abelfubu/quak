import { expect, test } from "@playwright/test";
import { connectToFixtureDb, installBackendMock, openQueryTab, runSql } from "./fixtures";

test("JSONB fields highlight in the inspector while grid cells stay lightweight", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await installBackendMock(page);
  await connectToFixtureDb(page);
  await openQueryTab(page);
  const grid = await runSql(page, "SELECT json_document");
  await page.keyboard.up("Meta");

  const jsonCell = grid.locator(".data-grid-cell").nth(1);
  await jsonCell.click();
  await expect(grid.locator(".shiki")).toHaveCount(0);
  await page.keyboard.press("p");

  const preview = page.locator(".inspector .json-preview");
  await expect(preview.locator(".shiki")).toBeVisible();
  await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  await expect(preview.locator(".shiki.github-dark")).toBeVisible();
  await expect(preview.getByText('"preferences"', { exact: true })).toBeVisible();
  await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
  await expect(preview.locator(".shiki.github-light")).toBeVisible();
  await expect(preview).toContainText("notifications");
  await expect(preview).toContainText("true");
  await expect(preview.locator("img")).toHaveCount(0);
  expect(errors).toEqual([]);
});
