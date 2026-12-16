import { expect, test } from "@playwright/test";
import { connectToFixtureDb, installBackendMock, monacoInput, openQueryTab } from "./fixtures";

test("the global Vim preference toggles Monaco without losing normal editing", async ({ page }) => {
  await installBackendMock(page);
  await connectToFixtureDb(page);
  await openQueryTab(page);

  const openSettings = async () => {
    await page.keyboard.press("Meta+,");
    return page.getByRole("dialog", { name: "Settings" });
  };

  let dialog = await openSettings();
  await dialog.getByRole("switch", { name: "Modal Vim navigation" }).click();
  await dialog.getByRole("button", { name: /^Save/ }).click();
  await expect(page.locator(".sql-editor-vim-source")).toBeEmpty();
  await monacoInput(page).focus();
  await page.keyboard.type("SELECT 1;");
  await expect(page.locator(".view-lines")).toContainText("SELECT 1;");
  await page.keyboard.press("Home");
  await page.keyboard.press("Alt+Shift+ArrowRight");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.keyboard.press("Meta+C");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("SELECT");
  await page.keyboard.press("ArrowRight");

  dialog = await openSettings();
  await dialog.getByRole("switch", { name: "Modal Vim navigation" }).click();
  await dialog.getByRole("button", { name: /^Save/ }).click();
  await expect(page.locator(".sql-editor-vim-source")).not.toBeEmpty();
  await monacoInput(page).focus();
  await page.keyboard.press("i");
  await page.keyboard.type("SELECT 2;");
  await expect(page.locator(".view-lines")).toContainText("SELECT 2;");
});
