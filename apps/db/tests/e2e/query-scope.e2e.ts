import { expect, test } from "@playwright/test";
import { connectViaManager, enterVimInsert, installBackendMock, invokeCalls, openQueryTab } from "./fixtures";

test("YAML connection IDs and query scope survive restart without localStorage password caching", async ({ page }) => {
  await installBackendMock(page);
  await page.goto("/");
  await connectViaManager(page);
  await openQueryTab(page);
  await enterVimInsert(page);
  await page.keyboard.type("SELECT 1");
  await page.keyboard.press("Meta+S");
  const dialog = page.getByRole("dialog", { name: "Save query" });
  await dialog.getByLabel("Query name").fill("local-work");
  await expect(dialog.getByRole("combobox", { name: "Scope" })).toHaveText(/This connection/);
  await dialog.getByRole("button", { name: "Save", exact: true }).click();

  await page.keyboard.press("Meta+Shift+B");
  await expect(page.locator(".section-header").filter({ hasText: "This connection" })).toContainText("1");
  await expect(page.locator(".saved-query-item")).toContainText("local-work.sql");
  const savedBefore = await page.evaluate(() => JSON.parse(localStorage.getItem("quak-db.saved-queries.v1")!)[0]);
  const customBefore = await page.evaluate(() => JSON.parse(localStorage.getItem("quak-db.schema-cache.v1")!)[0]);
  expect(savedBefore.scope).toEqual({ kind: "connection", connectionId: customBefore.id });
  expect(customBefore.password).toBeUndefined();

  await page.keyboard.press("m");
  await expect(page.locator(".section-header").filter({ hasText: "Global" })).toContainText("1");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("quak-db.saved-queries.v1")!)[0].scope)).toEqual({ kind: "global" });

  await page.reload();
  await expect(page.getByText("fixture-db", { exact: true }).first()).toBeVisible();
  const customAfter = await page.evaluate(() => JSON.parse(localStorage.getItem("quak-db.schema-cache.v1")!)[0]);
  expect(customAfter.id).toBe(customBefore.id);
  expect(customAfter.password).toBeUndefined();
  await page.getByText("fixture-db", { exact: true }).first().click();
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.locator(".topbar")).toContainText("fixture-db");
  await openQueryTab(page);
  await page.keyboard.press("Meta+Shift+B");
  await expect(page.locator(".saved-query-list")).toContainText("local-work.sql");
});

test("an orphaned query never switches connections silently and can become global", async ({ page }) => {
  await installBackendMock(page, {
    savedQueries: [{ id: "orphan", name: "orphan.sql", sql: "SELECT 1", updatedAt: 1, scope: { kind: "connection", connectionId: "deleted" }, engine: "postgres" }],
  });
  await page.goto("/");
  await connectViaManager(page);
  await openQueryTab(page);
  await page.keyboard.press("Meta+Shift+B");
  const item = page.locator(".saved-query-item");
  await expect(item).toContainText("orphan.sql");
  await expect(item).toHaveAttribute("aria-disabled", "true");
  await expect(page.locator(".section-header").filter({ hasText: "Connection unavailable" })).toBeVisible();
  await item.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("tablist", { name: "Open editors" })).toHaveCount(1);

  await page.keyboard.press("m");
  await expect(item).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.locator(".saved-query-list")).toContainText("orphan.sql");
});

test("a connection-scoped query explicitly reconnects its own connection from the palette", async ({ page }) => {
  await installBackendMock(page, {
    fileConnections: [
      { id: "local", name: "Local DB", engine: "postgres", host: "localhost", port: 5432, database: "postgres", username: "postgres", password: "", sslMode: "disable", readOnly: false },
      { id: "other", name: "Other DB", engine: "postgres", host: "other", port: 5432, database: "app", username: "postgres", password: "", sslMode: "disable", readOnly: false },
    ],
    savedQueries: [
      { id: "local-query", name: "local-only.sql", sql: "SELECT * FROM users;", updatedAt: 1, scope: { kind: "connection", connectionId: "local" }, engine: "postgres" },
      { id: "legacy", name: "legacy.sql", sql: "SELECT 1;", updatedAt: 1 },
    ],
  });
  await page.goto("/");
  await page.getByText("Other DB", { exact: true }).click();
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.locator(".topbar")).toContainText("Other DB");
  const writesBeforeReconnect = (await invokeCalls(page, "save_connection")).length;
  await openQueryTab(page);
  await page.keyboard.press("Meta+Shift+B");
  await expect(page.locator(".saved-query-item")).toContainText("legacy.sql");
  await expect(page.locator(".saved-query-item")).not.toContainText("local-only.sql");

  await page.keyboard.press("Meta+P");
  await page.getByRole("button", { name: "Queries", exact: true }).click();
  const local = page.getByRole("option", { name: /local-only\.sql/ });
  await expect(local).toContainText("Local DB");
  await local.click();
  await expect(page.locator(".topbar")).toContainText("Local DB");
  await expect(page.getByRole("tab", { name: "local-only.sql" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".view-lines")).toContainText("SELECT * FROM users;");
  expect((await invokeCalls(page, "save_connection")).length).toBe(writesBeforeReconnect);
});
