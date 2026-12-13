import { test, expect, invokeCalls } from "./fixtures";

test("Shift+R confirms a draft, marks it ready, refreshes, and toasts", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("option", { name: /Persist suite configuration/ }).click();
  const before = (await invokeCalls(page, "search_prs")).length;
  await page.keyboard.press("Shift+R");
  const dialog = page.getByRole("dialog", { name: "Ready for review" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("quak/db#2");
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".toast-message").filter({ hasText: "Marked quak/db#2 ready for review" })).toBeVisible();
  await expect.poll(async () => (await invokeCalls(page, "search_prs")).length).toBe(before + 1);
  const calls = await invokeCalls(page, "mark_pr_ready");
  expect(calls).toHaveLength(1);
  expect((calls[0].args as any).pr.number).toBe(2);
  await expect(page.getByRole("option", { name: /Persist suite configuration/ })).not.toContainText("draft");
});

test("ready failure preserves the confirmation and exposes the error", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("option", { name: /Persist suite configuration/ }).click();
  await page.evaluate(() => { (window as any).__GH_FAIL_READY__ = true; });
  const before = (await invokeCalls(page, "search_prs")).length;
  await page.keyboard.press("Shift+R");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Ready for review" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("alert")).toContainText("GitHub rejected ready for review");
  await expect(page.locator(".toast-message").filter({ hasText: "Could not mark ready" })).toBeVisible();
  expect(await invokeCalls(page, "mark_pr_ready")).toHaveLength(1);
  expect((await invokeCalls(page, "search_prs")).length).toBe(before);
});

test("non-draft ready action explains that no mutation is needed", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("option", { name: /Add the shared command palette/ }).click();
  await page.keyboard.press("Shift+R");
  await expect(page.locator(".toast-message").filter({ hasText: "already ready for review" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Ready for review" })).toHaveCount(0);
  expect(await invokeCalls(page, "mark_pr_ready")).toHaveLength(0);
});
