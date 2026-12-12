import { expect, test } from "@playwright/test";
import { installBackendMock, invokeCalls } from "./fixtures";

test("new queries load column completions without an existing schema cache", async ({ page }) => {
  await installBackendMock(page, {
    fileConnections: [{
      id: "fixture", engine: "postgres", name: "Fixture DB", host: "localhost", port: 5432,
      database: "postgres", username: "postgres", password: "", sslMode: "disable", readOnly: false,
    }],
  });
  await page.goto("/");
  await page.getByRole("option", { name: /Fixture DB/ }).dblclick();
  await expect(page.getByRole("treeitem", { name: /^users/ })).toBeVisible();
  await page.keyboard.press("Meta+T");
  const editor = page.locator(".monaco-editor textarea").last();
  await editor.focus();
  await page.keyboard.press("A");
  await editor.pressSequentially('SELECT * FROM "orderItems"');

  const popup = page.locator(".suggest-widget");
  await expect(popup).toBeVisible();
  await expect(popup).toContainText("orderItemId");
  await expect(popup).toContainText("displayName");
  expect((await invokeCalls(page)).filter((call) => call.cmd === "list_columns").length).toBeGreaterThan(0);
});

test("cold-start saved queries restore primary and foreign key completions", async ({ page }) => {
  await installBackendMock(page, {
    savedQueries: [{
      id: "cached-query", name: "cached.sql", sql: "SELECT * FROM users", updatedAt: 1,
      scope: { kind: "connection", connectionId: "cached" }, engine: "postgres",
    }],
    fileConnections: [{
      id: "cached", engine: "postgres", name: "Cached", host: "localhost", port: 5432,
      database: "postgres", username: "postgres", password: "", sslMode: "disable", readOnly: false,
    }],
  });
  await page.addInitScript(() => {
    localStorage.setItem("quak-db.schema-cache.v1", JSON.stringify([{
      id: "cached",
      schema: {
        schemas: ["public"],
        tables: [{ schema: "public", name: "users", kind: "table", columnCount: 2, rowEstimate: 1, totalBytes: 8192 }],
        tableColumns: { "public.users": ["userId", "teamId"] },
        columnMetadata: { "public.users": { userId: { isPk: true, isFk: false }, teamId: { isPk: false, isFk: true } } },
      },
    }]));
  });
  await page.goto("/");
  await expect(page.getByRole("option", { name: /Cached/ })).toBeVisible();
  await page.getByRole("option", { name: /Cached/ }).dblclick();
  await expect(page.getByRole("treeitem", { name: /^users/ })).toBeVisible();
  await page.keyboard.press("Meta+T");
  await page.getByRole("button", { name: "cached.sql", exact: true }).click();
  const editor = page.locator(".monaco-editor textarea").last();
  await editor.focus();
  await page.keyboard.press("A");
  await expect(page.locator(".mode-pill")).toHaveText("INSERT");
  await page.keyboard.press("Meta+K");
  const popup = page.locator(".suggest-widget");
  await expect(popup).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(popup).toContainText("teamId");
  expect((await invokeCalls(page)).filter((call) => call.cmd === "list_columns")).toHaveLength(0);
});
