import { test, expect } from "@playwright/test";
import { installBackendMock } from "./fixtures";

test("first connection focuses its table list; / focuses and applies the table filter", async ({ page }) => {
  await installBackendMock(page);
  await page.addInitScript(() => localStorage.clear());
  await page.goto("/");

  await page.getByLabel("Connection name").fill("First fixture DB");
  await page.getByRole("button", { name: /^Connect/ }).click();

  await expect(page.locator(".sexplorer")).toBeVisible();
  await expect(page.locator(".sexplorer")).toContainText("First fixture DB");
  const tree = page.getByRole("tree");
  await expect(tree.getByText("users", { exact: true })).toBeVisible();
  await expect(tree).toBeFocused();

  await page.keyboard.press("/");
  const filter = page.getByPlaceholder("Filter tables...");
  await expect(filter).toBeFocused();
  await page.keyboard.type("user");
  await expect(filter).toHaveValue("user");
  await expect(tree.getByText("users", { exact: true })).toBeVisible();
  await expect(tree.getByText("orders", { exact: true })).toHaveCount(0);
});
