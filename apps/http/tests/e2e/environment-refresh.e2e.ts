import { expect, test } from "@playwright/test";

test("refreshes environment variables after saving an environment file", async ({ page }) => {
  let password = "";
  await page.route("https://api.example.com/**", async (route) => {
    password = route.request().postDataJSON()?.password ?? "";
    await route.fulfill({ json: { status: "ok" } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "New HTTP file" }).click();
  const dialog = page.getByRole("dialog", { name: "New project file" });
  await dialog.getByRole("textbox").fill("environments/staging.json");
  await dialog.getByRole("button", { name: "Create file" }).click();
  await expect(page.getByRole("tab", { name: /staging.json/ })).toBeVisible();
  const trigger = page.getByRole("button", { name: "Select environment" });
  await trigger.click();
  await page.getByRole("option", { name: "Staging" }).click();
  const editor = page.locator(".http-monaco textarea");
  await editor.focus();
  await page.keyboard.press("i");
  await page.keyboard.press("Meta+A");
  await page.keyboard.type('{"host":"https://api.example.com","password":"updated-secret"}');
  await page.keyboard.press("Meta+S");
  await page.getByRole("tab", { name: /login.http/ }).click();
  await page.keyboard.press("Control+Enter");
  await expect.poll(() => password).toBe("updated-secret");
});
