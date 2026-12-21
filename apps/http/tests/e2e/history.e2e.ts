import { expect, test } from "@playwright/test";

test("saves, restores, and persists response history", async ({ page }) => {
  await page.route("https://api.example.com/**", async (route) => {
    await route.fulfill({ json: { status: "from-history" } });
  });
  await page.goto("/");
  await page.keyboard.press("Control+Enter");
  await expect(page.getByRole("code")).toContainText("from-history");
  await page.getByRole("button", { name: "Request history", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Request history" });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".http-history-row")).toHaveCount(1);
  await expect(dialog.locator(".http-history-method")).toHaveText("POST");
  await dialog.locator(".http-history-row").click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("code")).toContainText("from-history");

  await page.reload();
  await page.getByRole("button", { name: "Request history", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Request history" }).locator(".http-history-row")).toHaveCount(1);
});
