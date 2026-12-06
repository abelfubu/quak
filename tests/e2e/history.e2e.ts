import { expect, test } from "@playwright/test";
import { connectToFixtureDb, enterVimInsert, installBackendMock, invokeCalls, openQueryTab } from "./fixtures";

test("query history restores SQL without running it and supports j/k and d", async ({ page }) => {
  await installBackendMock(page);
  await connectToFixtureDb(page);
  await openQueryTab(page);
  await enterVimInsert(page);
  await page.keyboard.type("SELECT * FROM users;");
  await page.keyboard.press("Meta+Enter");
  await expect(page.getByRole("grid")).toBeVisible();

  await page.keyboard.press("Meta+Shift+B");
  await page.getByRole("tab", { name: /History/ }).click();
  const history = page.getByRole("list", { name: "Query history" });
  await expect(history).toContainText("SELECT * FROM users;");
  await expect(history).toContainText("1.2ms");

  await history.locator(".saved-query-item").click();
  await expect(page.locator(".view-lines")).toContainText("SELECT * FROM users;");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("quak.history.v1")!))).toHaveLength(1);
  expect(await invokeCalls(page, "run_query")).toHaveLength(1);

  await page.keyboard.press("Meta+Shift+B");
  await page.keyboard.press("2");
  const first = page.locator("[data-query-id] .saved-query-item").first();
  await expect(first).toBeFocused();
  await page.keyboard.press("k");
  await expect(first).toBeFocused();
  await page.keyboard.press("d");
  await expect(page.getByText("Run a query to record its history.")).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("quak.history.v1")!))).toEqual([]);
});

test("failed queries are recorded and can be restored", async ({ page }) => {
  await installBackendMock(page);
  await connectToFixtureDb(page);
  await openQueryTab(page);
  await enterVimInsert(page);
  await page.keyboard.type("FAIL");
  await page.keyboard.press("Meta+Enter");
  await expect(page.getByText("fixture syntax error")).toBeVisible();

  await page.keyboard.press("Meta+Shift+B");
  await page.getByRole("tab", { name: /History/ }).click();
  const history = page.getByRole("list", { name: "Query history" });
  await expect(history).toContainText("FAIL");
  await expect(history).toContainText("error");
  await history.locator(".saved-query-item").click();
  await expect(page.locator(".view-lines")).toContainText("FAIL");
  expect(await invokeCalls(page, "run_query")).toHaveLength(1);
});
