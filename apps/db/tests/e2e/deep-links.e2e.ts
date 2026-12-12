import { expect, test, type Page } from "@playwright/test";
import { installBackendMock, invokeCalls } from "./fixtures";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

const localConnection = {
  id: "local",
  engine: "postgres",
  name: "Local PostgreSQL",
  host: "localhost",
  port: 5432,
  database: "postgres",
  username: "postgres",
  password: "",
  sslMode: "disable",
  readOnly: true,
};

async function openDeepLink(page: Page, url: string) {
  await page.evaluate((value) => {
    window.dispatchEvent(new CustomEvent("quak:deep-link", { detail: value }));
  }, url);
}

test("a connection deep link connects and focuses the table explorer", async ({ page }) => {
  await installBackendMock(page, { fileConnections: [localConnection] });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Local PostgreSQL" })).toBeVisible();

  await openDeepLink(page, "quak://db/open?connection=local");

  await expect(page.locator(".tree")).toBeVisible();
  await expect(page.getByRole("tree")).toBeFocused();
  expect(await invokeCalls(page, "connect")).toHaveLength(1);
  expect(await invokeCalls(page, "run_query")).toHaveLength(0);
});

test("a saved-query deep link opens SQL in the editor without executing it", async ({ page }) => {
  await installBackendMock(page, {
    fileConnections: [localConnection],
    savedQueries: [{
      id: "slow-query",
      name: "Slow query.sql",
      sql: "SELECT * FROM users WHERE active = true;",
      updatedAt: 1,
      scope: { kind: "connection", connectionId: "local" },
      engine: "postgres",
    }],
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Local PostgreSQL" })).toBeVisible();

  await openDeepLink(page, "quak://db/open?connection=local&query=slow-query");

  await expect(page.getByRole("tab", { name: "Slow query.sql" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("textbox", { name: "Editor content" }))
    .toHaveValue("SELECT * FROM users WHERE active = true;");
  await expect(page.locator(".statusbar-feedback")).toContainText("not executed");
  await page.keyboard.press("Meta+Shift+B");
  await expect(page.getByRole("button", { name: "Slow query.sql", exact: true })).toBeFocused();
  await page.keyboard.press("y");
  await page.keyboard.press("l");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("quak://db/open?connection=local&query=slow-query");
  expect(await invokeCalls(page, "run_query")).toHaveLength(0);
});

test("a saved query cannot be opened against another connection", async ({ page }) => {
  await installBackendMock(page, {
    fileConnections: [localConnection],
    savedQueries: [{
      id: "private-query",
      name: "Private.sql",
      sql: "SELECT 1;",
      updatedAt: 1,
      scope: { kind: "connection", connectionId: "other" },
      engine: "postgres",
    }],
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Local PostgreSQL" })).toBeVisible();

  await openDeepLink(page, "quak://db/open?connection=local&query=private-query");

  await expect(page.locator(".toast")).toContainText("belongs to another connection");
  await expect(page.getByRole("tab", { name: "Private.sql" })).toHaveCount(0);
  expect(await invokeCalls(page, "connect")).toHaveLength(0);
  expect(await invokeCalls(page, "run_query")).toHaveLength(0);
});
