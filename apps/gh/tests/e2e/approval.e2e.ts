import { test, expect, invokeCalls } from "./fixtures";

test("approves the selected PR only after confirmation and refreshes", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".gh-pr-row")).toHaveCount(2);
  await page.keyboard.press("a");

  const dialog = page.getByRole("dialog", { name: "Approve pull request" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("quak/suite#1");
  await expect(dialog).toContainText("Add the shared command palette");
  await expect(dialog).toHaveCSS("width", "400px");
  await expect(dialog.getByRole("button", { name: "Close" })).toBeVisible();
  await expect(dialog.locator(".modal-header")).toHaveCSS("height", "49px");
  await expect(dialog.getByRole("heading", { name: "Approve pull request" })).toHaveCSS("font-size", "18px");
  await expect(dialog).not.toContainText("does not merge");
  expect((await dialog.boundingBox())!.height).toBeLessThan(320);
  const message = dialog.getByLabel("Approval message");
  await expect(message).toHaveValue(":thumbsup: LGTM");
  expect(await message.evaluate((element) => element.tagName)).toBe("TEXTAREA");
  await message.fill("Looks good :tada:");
  await page.keyboard.press("Enter");
  await expect(message).toHaveValue("Looks good :tada:\n");
  await message.fill("Looks good :tada:");
  const refreshes = (await invokeCalls(page, "search_prs")).length;
  await page.keyboard.press("Meta+Enter");

  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".toast-message").filter({ hasText: "Approved quak/suite#1" })).toBeVisible();
  const approvals = await invokeCalls(page, "approve_pr");
  expect(approvals).toHaveLength(1);
  expect((approvals[0].args as any).pr.number).toBe(1);
  expect((approvals[0].args as any).pr.repo).toBe("quak/suite");
  expect((approvals[0].args as any).message).toBe("Looks good :tada:");
  await expect.poll(async () => (await invokeCalls(page, "search_prs")).length).toBeGreaterThan(refreshes);
  const searchCalls = await invokeCalls(page, "search_prs");
  expect((searchCalls.at(-1)?.args as any).forceRefresh).toBe(true);
  await expect(page.locator(".gh-pr-row[aria-selected=true] .gh-pr-review")).toHaveAttribute("title", /Approved by /);
  await page.keyboard.press("l");
  await expect(page.locator(".gh-pr-row[aria-selected=true] .gh-pr-review")).toHaveAttribute("title", /Approved by /);
  await expect(page.locator(".gh-statusbar")).toContainText("Approved quak/suite#1");
});

test("keeps approval failures visible and protects draft PRs", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".gh-pr-row")).toHaveCount(2);
  await page.keyboard.press("a");
  const dialog = page.getByRole("dialog", { name: "Approve pull request" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Approval message")).toHaveValue(":thumbsup: LGTM");
  await page.evaluate(() => { (window as any).__GH_FAIL_APPROVAL__ = true; });
  await page.keyboard.press("Meta+Enter");
  await expect(dialog.getByRole("alert")).toHaveText("GitHub rejected the approval");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await page.keyboard.press("j");
  await expect(page.locator(".gh-pr-row[aria-selected=true]")).toContainText("Persist suite configuration");
  await page.keyboard.press("a");
  await expect(page.getByRole("dialog", { name: "Approve pull request" })).toHaveCount(0);
  await expect(page.locator(".gh-statusbar")).toContainText("Draft PR #2 cannot be approved");
  expect(await invokeCalls(page, "approve_pr")).toHaveLength(1);
});
