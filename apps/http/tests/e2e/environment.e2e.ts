import { expect, test } from "@playwright/test";

test("opens the environment menu and selects production", async ({ page }) => {
  let password = "";
  await page.route("https://api.example.com/**", async (route) => {
    password = route.request().postDataJSON()?.password ?? "";
    await route.fulfill({ json: { status: "ok" } });
  });
  await page.goto("/");
  const trigger = page.getByRole("button", { name: "Select environment" });
  await expect(trigger).toContainText("Local");
  await trigger.click();
  await expect(page.getByRole("listbox", { name: "Environment" })).toBeVisible();
  await page.getByRole("option", { name: "Production" }).click();
  await expect(trigger).toContainText("Production");
  await expect(page.getByRole("listbox", { name: "Environment" })).toHaveCount(0);
  await expect(page.getByRole("contentinfo", { name: "Workspace status" })).toContainText("production");
  await page.keyboard.press("Control+Enter");
  await expect.poll(() => password).toBe("production-secret");
});
