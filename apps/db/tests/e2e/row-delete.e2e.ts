import { expect, test } from "@playwright/test";
import { connectToFixtureDb, installBackendMock, invokeCalls } from "./fixtures";

const openUsers = async (page: import("@playwright/test").Page) => {
  await installBackendMock(page);
  await connectToFixtureDb(page);
  await page.getByRole("treeitem", { name: /^users/ }).dblclick();
  const grid = page.getByRole("grid");
  await expect(grid).toBeVisible();
  await grid.focus();
  return grid;
};

test("dd stages a row delete and commit sends its primary key without deleting early", async ({ page }) => {
  const grid = await openUsers(page);
  const firstRow = grid.locator("tbody tr").first();
  await expect(firstRow).toContainText("Ada Lovelace");

  await page.keyboard.press("Shift+D");
  await expect(page.locator(".inspector")).toContainText("DDL");

  await page.keyboard.type("dd");
  await expect(firstRow).toHaveClass(/data-grid-row-deleted/);
  await expect(firstRow).toContainText("Ada Lovelace");
  await expect(page.locator(".table-pending-badge")).toHaveText("1 pending change");
  expect(await invokeCalls(page, "apply_edits")).toHaveLength(0);

  await page.keyboard.press("c");
  const review = page.getByRole("region", { name: "Pending edits review" });
  await expect(review).toBeVisible();
  await expect(review).toContainText("ROW DELETE");
  await expect(review.locator(".edits-sql-body")).toContainText('DELETE FROM "public"."users"');
  await expect(review.locator(".edits-sql-body")).toContainText('WHERE "id" = 1;');

  await review.focus();
  await page.keyboard.press("Enter");
  await expect(review).toContainText("0 changes");
  const calls = await invokeCalls(page, "apply_edits");
  expect(calls).toHaveLength(1);
  expect(calls[0].args).toEqual(expect.objectContaining({
    edits: [],
    deletions: [{ schema: "public", table: "users", pkColumn: "id", pkValue: 1 }],
  }));

  await page.getByRole("tablist", { name: "Open editors" }).getByText("public.users", { exact: true }).click();
  await expect(page.locator("tbody tr").first()).not.toHaveClass(/data-grid-row-deleted/);
});

test("discarding a staged row delete restores the row without a backend mutation", async ({ page }) => {
  const grid = await openUsers(page);
  await page.keyboard.type("dd");
  await expect(grid.locator("tbody tr").first()).toHaveClass(/data-grid-row-deleted/);
  await page.keyboard.press("c");
  const review = page.getByRole("region", { name: "Pending edits review" });
  await expect(review).toBeVisible();

  await review.focus();
  await page.keyboard.press("x");
  await expect(review).toHaveCount(0);
  await expect(grid.locator("tbody tr").first()).not.toHaveClass(/data-grid-row-deleted/);
  expect(await invokeCalls(page, "apply_edits")).toHaveLength(0);
});
