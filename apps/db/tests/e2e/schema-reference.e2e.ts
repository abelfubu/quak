import { test, expect } from "@playwright/test";
import { connectToFixtureDb, installBackendMock, openQueryTab } from "./fixtures";

test("SQL sidebar filters saved queries and tables and shows catalog column counts", async ({ page }) => {
  await installBackendMock(page, {
    savedQueries: [
      { id: "users-query", name: "users.sql", sql: "SELECT * FROM users", updatedAt: 1 },
      { id: "orders-query", name: "orders.sql", sql: "SELECT * FROM orders", updatedAt: 2 },
    ],
  });
  await connectToFixtureDb(page);
  await openQueryTab(page);

  const schema = page.locator(".saved-query-schema");
  await expect(schema).toContainText("users");
  await expect(schema).toContainText("3 cols");
  await expect(schema).toContainText("wide_table");
  await expect(schema).toContainText("12 cols");

  await page.getByPlaceholder("Filter queries…").fill("orders");
  await expect(page.getByRole("list", { name: "Saved SQL queries" })).toContainText("orders.sql");
  await expect(page.getByRole("list", { name: "Saved SQL queries" })).not.toContainText("users.sql");
  await expect(schema).toContainText("orders");
  await expect(schema).toContainText("2 cols");
  await expect(schema).not.toContainText("users");
});
