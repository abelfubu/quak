import { test, expect } from "@playwright/test";
import {
  connectToFixtureDb,
  enterVimInsert,
  installBackendMock,
  openQueryTab,
  SAVED_QUERIES_KEY,
} from "./fixtures";

test("first save asks for a name; c renames the saved query and its open tab", async ({ page }) => {
  await installBackendMock(page);
  await connectToFixtureDb(page);
  await openQueryTab(page);
  await enterVimInsert(page);
  await page.keyboard.type("SELECT * FROM users;");
  await page.keyboard.press("Meta+S");

  const saveDialog = page.getByRole("dialog", { name: "Save query" });
  await expect(saveDialog).toBeVisible();
  await saveDialog.getByLabel("Query name").fill("Daily users");
  await saveDialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(saveDialog).not.toBeVisible();
  await expect(page.getByRole("tab", { name: /Daily users\.sql/ })).toBeVisible();
  await expect(page.getByRole("list", { name: "Saved SQL queries" })).toContainText("Daily users.sql");

  await page.keyboard.press("Meta+Shift+B");
  const queryItem = page.getByRole("button", { name: /Daily users\.sql/ }).first();
  await expect(queryItem).toBeFocused();
  await page.keyboard.press("c");

  const renameDialog = page.getByRole("dialog", { name: "Rename query" });
  await expect(renameDialog).toBeVisible();
  await expect(renameDialog.getByLabel("Query name")).toHaveValue("Daily users");
  await renameDialog.getByLabel("Query name").fill("Active users");
  await page.keyboard.press("Enter");

  await expect(renameDialog).not.toBeVisible();
  await expect(page.getByRole("tab", { name: /Active users\.sql/ })).toBeVisible();
  await expect(page.getByRole("list", { name: "Saved SQL queries" })).toContainText("Active users.sql");
  const stored = await page.evaluate((key) => localStorage.getItem(key), SAVED_QUERIES_KEY);
  expect(stored).toContain("Active users.sql");
  expect(stored).not.toContain("Daily users.sql");
});
