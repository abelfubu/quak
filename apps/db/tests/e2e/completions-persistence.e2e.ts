import { expect, test } from "@playwright/test";
import { installBackendMock, invokeCalls } from "./fixtures";

test("cold-start saved queries restore primary and foreign key completions", async ({ page }) => {
  await installBackendMock(page);
  await page.addInitScript(() => {
    localStorage.setItem("quak-db.custom-connections.v1", JSON.stringify([{
      id: "cached", engine: "postgres", name: "Cached", host: "localhost", port: 5432,
      database: "postgres", username: "postgres", sslMode: "disable", readOnly: false,
      schema: {
        schemas: ["public"],
        tables: [{ schema: "public", name: "users", kind: "table", columnCount: 2, rowEstimate: 1, totalBytes: 8192 }],
        tableColumns: { "public.users": ["userId", "teamId"] },
        columnMetadata: { "public.users": { userId: { isPk: true, isFk: false }, teamId: { isPk: false, isFk: true } } },
      },
    }]));
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: /^Cached/ })).toBeVisible();
  await page.getByRole("button", { name: /^Cached/ }).click();
  await expect(page.getByRole("treeitem", { name: /^users/ })).toBeVisible();
  await page.keyboard.press("Meta+T");
  const editor = page.locator(".monaco-editor textarea").last();
  await editor.focus();
  await page.keyboard.press("i");
  await page.keyboard.type("SELECT * FROM users");
  const popup = page.locator(".suggest-widget");
  await expect(popup).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(popup.locator(".completion-item-detail")).toHaveText("teamId");
  expect((await invokeCalls(page)).filter((call) => call.cmd === "list_columns")).toHaveLength(0);
});
