import { test, expect, invokeCalls } from "./fixtures";

async function openReviewerPicker(page: any) {
  await page.keyboard.press("K");
  await page.getByRole("option", { name: /Request reviewers/ }).click();
}

test("reviewer picker filters, multi-selects, submits, refreshes, and toasts", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("option", { name: /Add the shared command palette/ }).click();
  await openReviewerPicker(page);
  const dialog = page.getByRole("dialog", { name: "Request reviewers" });
  await expect(dialog).toBeVisible();
  const search = dialog.getByRole("textbox", { name: "Reviewers" });
  await expect(search).toBeFocused();
  await search.fill("zo");
  await page.keyboard.press("Space");
  await expect(dialog.getByRole("option", { name: "zoe" })).toHaveAttribute("aria-selected", "true");
  await search.fill("ad");
  await page.keyboard.press("Space");
  const refreshes = (await invokeCalls(page, "search_prs")).length;
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  const calls = await invokeCalls(page, "request_reviewers");
  expect(calls).toHaveLength(1);
  expect((calls[0].args as any).reviewers).toEqual(["zoe"]);
  expect((calls[0].args as any).pr.number).toBe(1);
  await expect.poll(async () => (await invokeCalls(page, "search_prs")).length).toBe(refreshes + 1);
  await expect(page.locator(".toast-message").filter({ hasText: "Requested 1 reviewer" })).toBeVisible();
});

test("reviewer failures preserve the dialog and retry state", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => { (window as any).__GH_FAIL_REVIEWER_LIST__ = true; });
  await openReviewerPicker(page);
  const dialog = page.getByRole("dialog", { name: "Request reviewers" });
  await expect(dialog.getByRole("alert")).toContainText("Could not list collaborators");
  expect(await invokeCalls(page, "request_reviewers")).toHaveLength(0);
  await page.keyboard.press("Escape");
  await page.evaluate(() => { (window as any).__GH_FAIL_REVIEWER_LIST__ = false; (window as any).__GH_FAIL_REVIEWERS__ = true; });
  await openReviewerPicker(page);
  await page.keyboard.press("Space");
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("alert")).toContainText("GitHub rejected reviewers");
  await expect(page.locator(".toast-message").filter({ hasText: "Could not request reviewers" })).toBeVisible();
});

test("i assigns the selected PR and reports refresh and failure", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("option", { name: /Add the shared command palette/ }).click();
  const refreshes = (await invokeCalls(page, "search_prs")).length;
  await page.keyboard.press("i");
  await expect.poll(async () => (await invokeCalls(page, "search_prs")).length).toBe(refreshes + 1);
  const calls = await invokeCalls(page, "assign_self");
  expect(calls).toHaveLength(1);
  expect((calls[0].args as any).pr.number).toBe(1);
  await expect(page.locator(".toast-message").filter({ hasText: "Assigned quak/suite#1 to you" })).toBeVisible();
  await page.evaluate(() => { (window as any).__GH_FAIL_ASSIGN__ = true; });
  await page.keyboard.press("i");
  await expect(page.locator(".toast-message").filter({ hasText: "Could not assign pull request" })).toBeVisible();
  expect(await invokeCalls(page, "assign_self")).toHaveLength(2);
});
