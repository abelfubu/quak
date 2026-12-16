import { expect, test } from "@playwright/test";
import { installGhMock, invokeCalls } from "./fixtures";

test("focus triggers a fresh background sync", async ({ page }) => {
  await installGhMock(page);
  await page.goto("/");
  await expect(page.locator(".gh-pr-row")).toHaveCount(2);
  const before = (await invokeCalls(page, "search_prs")).length;

  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(async () => (await invokeCalls(page, "search_prs")).length).toBe(before + 1);
  const calls = await invokeCalls(page, "search_prs");
  expect(calls.at(-1)?.args.forceRefresh).toBe(true);

  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect.poll(async () => (await invokeCalls(page, "search_prs")).length).toBe(before + 2);
  expect((await invokeCalls(page, "search_prs")).at(-1)?.args.forceRefresh).toBe(true);
});
