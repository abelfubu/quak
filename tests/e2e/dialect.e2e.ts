import { expect, test } from "@playwright/test";
import { enterVimInsert, installBackendMock, openQueryTab } from "./fixtures";

test("MySQL connections use database metadata, backtick completions, and MySQL formatting", async ({ page }) => {
  await installBackendMock(page);
  await page.goto("/");
  await page.getByLabel("Connection name").fill("mysql-fixture");
  await page.getByRole("combobox", { name: "Database engine" }).click();
  await page.getByRole("option", { name: "MySQL (driver planned)" }).click();
  await expect(page.getByLabel("Port", { exact: true })).toHaveValue("3306");
  await page.getByLabel("Database", { exact: true }).fill("app");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByRole("treeitem", { name: /orderItems/ })).toBeVisible();
  await expect(page.locator(".sexplorer-schema")).toContainText("APP");

  await openQueryTab(page);
  await expect(page.getByRole("button", { name: "Explain", exact: true })).toHaveCount(0);
  await enterVimInsert(page);
  await page.keyboard.type("SELECT * FROM ");
  await page.keyboard.press("Meta+K");
  const suggest = page.locator(".suggest-widget");
  await expect(suggest).toBeVisible();
  await suggest.locator(".monaco-list-row").filter({ hasText: "orderItems" }).click();
  await expect(page.locator(".view-lines")).toContainText("`orderItems`");
  await expect(page.locator(".view-lines")).not.toContainText('"orderItems"');

  await page.keyboard.press("End");
  await page.keyboard.type(" WHERE ");
  await page.keyboard.press("Meta+K");
  await expect(suggest).toBeVisible();
  await suggest.locator(".monaco-list-row").filter({ hasText: "displayName" }).click();
  await expect(page.locator(".view-lines")).toContainText("`displayName`");

  await page.getByRole("button", { name: "Format", exact: true }).click();
  console.log("mysql-format", await page.locator(".view-lines").innerText());
  console.log("mysql-toast", await page.locator("body").innerText());
  await expect(page.locator(".view-lines")).toContainText("`orderItems`");
  await expect(page.locator(".view-lines")).toContainText("WHERE");
});
