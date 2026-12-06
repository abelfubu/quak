/**
 * Saved queries: deletion requires confirmation and persists across reload.
 * Persistence goes through localStorage key "quak-db.saved-queries.v1".
 */
import { test, expect } from "@playwright/test";
import {
  connectToFixtureDb,
  connectViaManager,
  installBackendMock,
  openQueryTab,
  SAVED_QUERIES_KEY,
} from "./fixtures";

const SEED = {
  id: "sq-1",
  name: "daily-users.sql",
  sql: "SELECT * FROM users;",
  updatedAt: 1_700_000_000_000,
};
const SECOND = {
  id: "sq-2",
  name: "active-users.sql",
  sql: "SELECT * FROM users WHERE active;",
  updatedAt: 1_700_000_000_001,
};

test("j/k navigate saved queries; d deletes and c renames the focused query", async ({ page }) => {
  await installBackendMock(page, { savedQueries: [SEED, SECOND] });
  await connectToFixtureDb(page);
  await openQueryTab(page);
  await page.keyboard.press("Meta+Shift+B");

  const first = page.getByRole("button", { name: new RegExp(SEED.name) }).first();
  const second = page.getByRole("button", { name: new RegExp(SECOND.name) }).first();
  await expect(first).toBeFocused();
  await expect(first).toHaveCSS("outline-style", "none");
  await page.keyboard.press("k");
  await expect(first).toBeFocused();
  await page.keyboard.press("j");
  await expect(second).toBeFocused();
  await page.keyboard.press("j");
  await expect(second).toBeFocused();

  await page.keyboard.press("d");
  let dialog = page.getByRole("dialog", { name: "Delete saved query" });
  await expect(dialog).toContainText(SECOND.name);
  await expect(dialog.getByRole("button", { name: /Cancel/ }).getByText("Esc")).toBeVisible();
  await expect(dialog.getByRole("button", { name: /Delete/ }).locator("kbd")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(second).toBeFocused();

  await page.keyboard.press("k");
  await expect(first).toBeFocused();
  await page.keyboard.press("c");
  await expect(page.getByRole("dialog", { name: "Rename query" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(first).toBeFocused();

  await page.keyboard.press("d");
  dialog = page.getByRole("dialog", { name: "Delete saved query" });
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(first).toHaveCount(0);
  await expect(second).toBeFocused();
});

test("saved-query deletion requires confirmation and survives page reload", async ({ page }) => {
  await installBackendMock(page, { savedQueries: [SEED] });
  await connectToFixtureDb(page);
  await openQueryTab(page);

  const list = page.getByRole("list", { name: "Saved SQL queries" });
  await expect(list.getByText(SEED.name)).toBeVisible();

  // Monaco must release Cmd+Shift+B so the saved query can be deleted
  // without leaving the keyboard.
  await page.keyboard.press("Meta+Shift+B");
  const queryItem = page.getByRole("button", { name: new RegExp(SEED.name) }).first();
  await expect(queryItem).toBeFocused();

  // Deleting asks for confirmation; Cancel keeps the query.
  await page.keyboard.press("Delete");
  const dialog = page.getByRole("dialog", { name: "Delete saved query" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: /Cancel/ }).click();
  await expect(dialog).not.toBeVisible();
  await expect(list.getByText(SEED.name)).toBeVisible();

  // Confirming deletes it and persists the removal.
  await page.getByRole("button", { name: `Delete ${SEED.name}` }).click();
  await page.keyboard.press("Enter");
  // The open editor tab intentionally keeps its SQL and title.
  await expect(list.getByText(SEED.name)).toHaveCount(0);
  const stored = await page.evaluate((key) => localStorage.getItem(key), SAVED_QUERIES_KEY);
  expect(stored).not.toContain(SEED.name);

  // Full reload: the query stays deleted (backend mock re-seeds nothing —
  // the localStorage seed only applies when the key is absent).
  await page.reload();
  await connectViaManager(page);
  await openQueryTab(page);
  await expect(page.getByText(SEED.name)).toHaveCount(0);
  const storedAfterReload = await page.evaluate(
    (key) => localStorage.getItem(key),
    SAVED_QUERIES_KEY,
  );
  expect(storedAfterReload).not.toContain(SEED.name);
});
