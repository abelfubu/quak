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

test("a adds an editable draft and dd discards it without a backend mutation", async ({ page }) => {
  const grid = await openUsers(page);
  await page.keyboard.press("a");
  const draft = grid.locator("tbody tr").last();
  await expect(draft).toHaveClass(/data-grid-row-inserted/);
  await expect(grid.locator("tbody tr")).toHaveCount(4);
  await expect(page.locator(".table-pending-badge")).toHaveText("1 pending change");
  expect(await invokeCalls(page, "apply_edits")).toHaveLength(0);

  await page.keyboard.press("i");
  await page.getByRole("textbox", { name: "Edit id" }).fill("4");
  await page.keyboard.press("Enter");
  await expect(draft.locator("td").nth(1)).toHaveText("4");
  await page.keyboard.type("dd");
  await expect(grid.locator("tbody tr")).toHaveCount(3);
  await expect(page.locator(".table-pending-badge")).toHaveCount(0);
  expect(await invokeCalls(page, "apply_edits")).toHaveLength(0);
});

test("Shift+A duplicates editable values and commits one INSERT RETURNING row", async ({ page }) => {
  const grid = await openUsers(page);
  await page.keyboard.press("Shift+A");
  const draft = grid.locator("tbody tr").last();
  await expect(draft).toHaveClass(/data-grid-row-inserted/);
  await expect(draft).toContainText("Ada Lovelace");
  await expect(draft.locator("td").nth(1)).toHaveText("DEFAULT");

  await page.keyboard.press("i");
  await page.getByRole("textbox", { name: "Edit name" }).fill("Ada Copy");
  await page.keyboard.press("Enter");
  await page.keyboard.press("c");
  const review = page.getByRole("region", { name: "Pending edits review" });
  await expect(review).toContainText("ROW INSERT");
  await expect(review.locator(".edits-sql-body")).toContainText("VALUES ('Ada Copy', 'ada@example.com') RETURNING *;");

  await review.focus();
  await page.keyboard.press("Enter");
  await expect(review).toContainText("0 changes");
  const calls = await invokeCalls(page, "apply_edits");
  expect(calls).toHaveLength(1);
  expect(calls[0].args).toEqual(expect.objectContaining({
    edits: [],
    deletions: [],
    inserts: [{
      schema: "public",
      table: "users",
      values: [
        { column: "name", dataType: "text", value: "Ada Copy" },
        { column: "email", dataType: "text", value: "ada@example.com" },
      ],
    }],
  }));
});
