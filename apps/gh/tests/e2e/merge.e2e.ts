import { test, expect, invokeCalls } from "./fixtures";

test("m confirms a repository-policy merge and refreshes after success", async ({ page }) => {
  await page.addInitScript(() => { (window as any).__GH_ALLOW_MERGE__ = true; });
  await page.goto("/");
  const row = page.getByRole("option", { name: /Add the shared command palette/ });
  await expect(row).toBeVisible();
  const selectedId = await row.getAttribute("data-pr-id");
  await page.keyboard.press("m");
  const dialog = page.getByRole("dialog", { name: /Merge #/ });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("preferred available merge strategy");
 await expect(dialog.getByRole("button", { name: /^Merge/ })).toBeEnabled();
 await expect(dialog.getByRole("button", { name: /^Merge/ })).toHaveClass(/btn-primary/);
  expect((await invokeCalls(page, "merge_pr")).length).toBe(0);
  await page.keyboard.press("x");
  await expect(dialog).toHaveCount(0);
  expect((await invokeCalls(page, "merge_pr")).length).toBe(0);
  await page.keyboard.press("m");
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  const calls = await invokeCalls(page, "merge_pr");
  expect(calls).toHaveLength(1);
  expect(calls[0].args.pr.id).toBe(selectedId);
  await expect(page.locator(".toast").last()).toContainText("using squash");
});

test("merge errors stay in the dialog and drafts cannot merge", async ({ page }) => {
  await page.addInitScript(() => { (window as any).__GH_ALLOW_MERGE__ = true; });
  await page.addInitScript(() => { (window as any).__GH_FAIL_MERGE__ = true; });
  await page.goto("/");
  await expect(page.getByRole("option", { name: /Add the shared command palette/ })).toBeVisible();
  await page.keyboard.press("m");
  const dialog = page.getByRole("dialog", { name: /Merge #/ });
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("alert")).toContainText("Repository policy rejected");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await page.evaluate(() => { (window as any).__GH_FAIL_MERGE__ = false; });
  await page.getByRole("tab", { name: /Review/ }).click();
  // The fixture's selected PR is made draft without changing its identity.
  await page.evaluate(() => { (window as any).__GH_FORCE_DRAFT__ = true; });
  await page.keyboard.press("r");
  await expect(page.getByRole("option").first()).toBeVisible();
  await page.keyboard.press("m");
  await expect(page.getByRole("dialog", { name: /Merge #/ })).toHaveCount(0);
  expect((await invokeCalls(page, "merge_pr")).length).toBe(1);
});
