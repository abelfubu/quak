import { test, expect, invokeCalls } from "./fixtures";

test("f folds repository groups and persists the queue and folds", async ({ page }) => {
  await page.goto("/");
  const row = page.getByRole("option", { name: /Add the shared command palette/ });
  await expect(row).toBeVisible();
  await row.click();
  await page.getByRole("tab", { name: /Review/ }).click();
  await page.keyboard.press("f");
  await expect(row).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Requested from you/ })).toHaveAttribute("aria-expanded", "false");
  await page.reload();
  await expect(page.getByRole("tab", { name: /Review/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: /Requested from you/ })).toHaveAttribute("aria-expanded", "false");
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("quak.gh.ui.v1")!));
  expect(stored.sectionId).toBe("review");
  expect(stored.foldedGroups["review:review:you"]).toBe(true);
  await page.getByRole("button", { name: /Requested from you/ }).click();
  await expect(page.getByRole("option", { name: /Add the shared command palette/ })).toBeVisible();
});

test("60-second refresh preserves results when GitHub fails", async ({ page }) => {
  await page.clock.install();
  await page.goto("/");
  await expect(page.getByRole("option", { name: /Add the shared command palette/ })).toBeVisible();
  const initial = (await invokeCalls(page, "search_prs")).length;
  const inbox = page.locator(".gh-pr-list");
  await inbox.focus();
  await page.evaluate(() => {
    (window as any).__GH_FAIL_SYNC__ = true;
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
  });
  await page.keyboard.press("Meta+P");
  await expect(page.getByRole("dialog", { name: "Command Palette" })).toBeVisible();
  await page.clock.runFor(60_000);
  await expect.poll(async () => (await invokeCalls(page, "search_prs")).length).toBe(initial + 1);
  await expect(page.locator(".gh-pr-list").getByRole("option", { name: /Add the shared command palette/ })).toBeVisible();
  await expect(page.locator(".gh-sync-error")).toContainText("Background sync failed");
  await expect(page.locator(".gh-empty.gh-error")).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Command Palette" }).getByRole("textbox", { name: "Search commands" })).toBeFocused();
});

test("concurrent refreshes coalesce into one follow-up", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".gh-pr-row")).toHaveCount(2);
  const initial = (await invokeCalls(page, "search_prs")).length;
  await page.evaluate(() => { (window as any).__GH_SEARCH_DELAY__ = 200; });
  await page.keyboard.press("r");
  await page.keyboard.press("Meta+r");
  await page.waitForTimeout(80);
  expect((await invokeCalls(page, "search_prs")).length).toBe(initial + 1);
  await expect.poll(async () => (await invokeCalls(page, "search_prs")).length).toBe(initial + 2);
  await page.waitForTimeout(250);
  expect((await invokeCalls(page, "search_prs")).length).toBe(initial + 2);
});

test("a failed queue keeps only its previous section rows", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".gh-pr-row")).toHaveCount(2);
  await page.evaluate(() => { (window as any).__GH_FAIL_REVIEW_QUEUE__ = true; });
  await page.keyboard.press("r");
  await expect(page.locator(".gh-sync-error")).toContainText("Review: Review queue unavailable");
  await page.getByRole("tab", { name: /Review/ }).click();
  await page.getByRole("button", { name: /Your teams/ }).click();
  await expect(page.locator(".gh-pr-row")).toHaveCount(2);
  await expect(page.getByRole("option", { name: /Add the shared command palette/ })).toBeVisible();
});

test("review queues separate direct and team requests and fold with f", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("tab", { name: /Review/ }).click();
  const direct = page.getByRole("button", { name: /Requested from you/ });
  const teams = page.getByRole("button", { name: /Your teams/ });
  await expect(direct).toBeVisible();
  await expect(teams).toBeVisible();
  const directRow = page.getByRole("option", { name: /Add the shared command palette/ });
  await directRow.click();
  await page.keyboard.press("f");
  await expect(direct).toHaveAttribute("aria-expanded", "false");
  await expect(directRow).toHaveCount(0);
  await teams.click();
  await expect(page.getByRole("option", { name: /Persist suite configuration/ })).toBeVisible();
  await direct.click();
  await expect(directRow).toBeVisible();
});

test("stacked view builds and folds a head/base PR chain", async ({ page }) => {
  await page.addInitScript(() => { (window as any).__GH_STACKED_VIEW__ = true; });
  await page.goto("/");
  await page.getByRole("tab", { name: /Stacked/ }).click();
  const stack = page.locator(".gh-repo-heading").filter({ hasText: "quak/suite" });
  await expect(stack).toContainText("feat/shared-palette");
  await expect(page.locator(".gh-pr-row")).toHaveCount(2);
  await page.getByRole("option", { name: /Add the shared command palette/ }).click();
  await page.keyboard.press("f");
  await expect(page.getByRole("option", { name: /Add the shared command palette/ })).toHaveCount(0);
  await expect(stack).toHaveAttribute("aria-expanded", "false");
  await stack.click();
  await expect(page.getByRole("option", { name: /Add the shared command palette/ })).toBeVisible();
});

test("below 160px a compact queue rail replaces the full chrome", async ({ page }) => {
  await page.setViewportSize({ width: 150, height: 800 });
  await page.goto("/");
  const rail = page.getByRole("navigation", { name: "Compact inbox queues" });
  await expect(rail).toBeVisible();
  await expect(page.locator(".gh-topbar")).toBeHidden();
  await expect(page.locator(".gh-workspace")).toBeHidden();
  await expect(page.locator(".gh-statusbar")).toBeHidden();
  await rail.getByRole("button", { name: "Open Review" }).click();
  await expect(rail.getByRole("button", { name: "Open Review" })).toHaveAttribute("aria-current", "page");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.setViewportSize({ width: 160, height: 800 });
  await expect(rail).toBeHidden();
  await expect(page.locator(".gh-topbar")).toBeVisible();
});
