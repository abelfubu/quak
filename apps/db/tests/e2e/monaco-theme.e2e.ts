import { expect, test } from "@playwright/test";
import { connectToFixtureDb, installBackendMock, openQueryTab } from "./fixtures";

test("Monaco accepts shorthand colors from a light theme", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await installBackendMock(page);
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      document.documentElement.dataset.theme = "light";
      document.documentElement.style.setProperty("--surface-container-lowest", "#fff");
    });
  });
  await connectToFixtureDb(page);
  await openQueryTab(page);
  await expect(page.locator(".sql-editor-error")).toHaveCount(0);
  await expect(page.locator(".monaco-editor")).toBeVisible();
  expect(errors.filter((error) => error.includes("Illegal value for token color"))).toEqual([]);
});
