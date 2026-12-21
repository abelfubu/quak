import { expect, installGhMock, invokeCalls, test } from "./fixtures";

test("switches the active GitHub account and refreshes the inbox", async ({ page }) => {
  await installGhMock(page);
  await page.addInitScript(() => {
    (window as any).__GH_ACCOUNTS__ = [
      { username: "octocat", hostname: "github.com", active: true },
      { username: "work-account", hostname: "github.com", active: false },
    ];
  });
  await page.goto("/");
  const account = page.getByLabel("GitHub account");
  await expect(account).toHaveValue("octocat");
  await account.selectOption("work-account");
  await expect(account).toHaveValue("work-account");
  await expect(page.locator(".toast-message").filter({ hasText: "Switched to @work-account" })).toBeVisible();
  const calls = await invokeCalls(page, "github_switch_account");
  expect(calls[0].args).toEqual({ username: "work-account", hostname: "github.com" });
});
