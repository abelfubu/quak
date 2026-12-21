import { expect, invokeCalls, test } from "./fixtures";

test("loads YAML sections, grouped PRs, navigation, filtering, and preview", async ({ page }, testInfo) => {
  await page.goto("/");
  const sync = page.getByRole("button", { name: "Sync pull requests", exact: true });
  const actions = page.getByRole("button", { name: "Actions", exact: true });
  const preview = page.getByRole("button", { name: "Toggle PR preview", exact: true });
  await expect(sync).toHaveText("R");
  await expect(actions).toHaveText("K");
  await expect(preview).toHaveText("P");
  await expect(sync).not.toContainText("Sync");
  await expect(actions).not.toContainText("Actions");
  await expect(preview).not.toContainText("Preview");
  await expect(page.locator(".gh-user")).toHaveText("@octocat");
  const logo = page.getByRole("img", { name: "quak", exact: true });
  await expect(logo).toBeVisible();
  await expect(page.locator(".gh-brand .quak-product-label")).toHaveText("gh");
  await expect(logo).toHaveAttribute("viewBox", "0 0 280 110.5");
  expect(await logo.evaluate((element) => element.getBoundingClientRect().height)).toBe(24);
  await expect(page.locator(".gh-sync-summary")).toContainText("2 open");
  await expect(page.locator(".gh-repo-heading")).toHaveCount(2);
  await expect(page.locator(".gh-pr-row[aria-selected=true]")).toContainText("Add the shared command palette");
  await expect(page.locator(".gh-pr-row[aria-selected=true] .gh-pr-title")).toHaveCSS("padding-left", "0px");
  await expect(page.locator(".gh-pr-row[aria-selected=true]")).toHaveCSS("display", "grid");
 await expect(page.locator(".gh-pr-row[aria-selected=true]")).toHaveCSS("border-radius", "0px");
 await expect(page.locator(".gh-pr-row[aria-selected=true]")).toHaveCSS("box-shadow", "none");
 await expect(page.locator(".gh-repo-group").first()).toHaveCSS("overflow", "hidden");
 await expect(page.locator(".gh-repo-group").first()).toHaveCSS("margin-bottom", "0px");
 await expect(page.locator(".gh-pr-list")).toHaveCSS("padding", "0px");
 await expect(page.locator(".gh-pr-row[aria-selected=true]")).toHaveCSS("border-color", "rgba(0, 0, 0, 0)");
 await expect(page.locator(".gh-repo-group").first()).toHaveCSS("border-color", /rgb\(/);
  await expect(page.locator(".gh-topbar")).toHaveCSS("height", "40px");
  const previewWidth = await page.locator(".gh-preview").evaluate((element) => element.getBoundingClientRect().width);
  const appWidth = await page.locator(".gh-app").evaluate((element) => element.getBoundingClientRect().width);
  expect(previewWidth).toBe(appWidth / 2);
  await expect(page.locator(".gh-pr-title").first()).toHaveCSS("font-family", /Geist Mono/);
  await expect(page.locator(".gh-preview-title h1")).toHaveCSS("font-family", /Geist Mono/);
  await expect(page.locator(".gh-preview-stats")).toHaveCSS("grid-template-columns", /.+ .+ .+/);
  await expect(page.locator(".gh-quick-actions")).toHaveCount(0);
  const openReview = page.getByRole("button", { name: "Open in quak review", exact: true });
  const hidePreview = page.getByRole("button", { name: "Hide PR preview", exact: true });
  const openBox = await openReview.boundingBox();
  const hideBox = await hidePreview.boundingBox();
  expect(openBox?.y).toBe(hideBox?.y);
  expect(openBox!.x).toBeLessThan(hideBox!.x);
  await page.screenshot({ path: testInfo.outputPath("inbox.png") });
  await expect(page.locator(".gh-preview-body h1")).toContainText("Add the shared command palette");
  await expect(page.locator(".gh-description-box .markdown-body")).toContainText("Closes #42");
  expect((await invokeCalls(page, "search_prs")).length).toBe(1);
  expect((await invokeCalls(page, "search_prs"))[0].args).toMatchObject({ queries: expect.any(Array) });

  await page.keyboard.press("j");
  await expect(page.locator(".gh-pr-row[aria-selected=true]")).toContainText("Persist suite configuration");
  await expect(page.locator(".gh-preview-body h1")).toContainText("Persist suite configuration");
  await page.keyboard.press("k");
  await expect(page.locator(".gh-pr-row[aria-selected=true]")).toContainText("Add the shared command palette");

  await page.keyboard.press("/");
  const filterDialog = page.getByRole("dialog", { name: "Filter pull requests" });
  await filterDialog.getByRole("textbox", { name: "Filter" }).fill("missing");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Inbox zero")).toBeVisible();
  await page.keyboard.press("/");
  await filterDialog.getByRole("textbox", { name: "Filter" }).fill("");
  await page.keyboard.press("Enter");
  await expect(page.locator(".gh-pr-row")).toHaveCount(2);
});

test("flat view, section counts, open, and copy URL work", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await expect(page.locator(".gh-pr-row")).toHaveCount(2);
  await page.getByRole("tab", { name: /Stacked/ }).click();
  await expect(page.locator(".gh-repo-heading")).toHaveText(/All repositories/);
  await page.keyboard.press("Enter");
  expect((await invokeCalls(page, "open_pr")).at(-1)?.args).toEqual({ url: "https://github.com/quak/suite/pull/1" });
  await page.keyboard.press("y");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("https://github.com/quak/suite/pull/1");
});

test("opens the selected PR in quak review and offers safe fallbacks when unavailable", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".gh-pr-row")).toHaveCount(2);

  await page.keyboard.press("Shift+V");
  await expect.poll(async () => (await invokeCalls(page, "open_quak_review")).length).toBe(1);
  expect((await invokeCalls(page, "open_quak_review"))[0].args).toEqual({ repo: "quak/suite", number: 1 });
  await expect(page.locator(".gh-pr-row[aria-selected=true]")).toContainText("Add the shared command palette");

  await page.evaluate(() => { (window as any).__GH_FAIL_REVIEW_APP__ = true; });
  await page.getByRole("button", { name: "Open in quak review", exact: true }).click();
  const fallback = page.getByRole("dialog", { name: "quak review is unavailable" });
  await expect(fallback).toBeVisible();
  await expect(fallback).toContainText("Your inbox selection has not changed");
  await page.keyboard.press("j");
  await expect(page.locator(".gh-pr-row[aria-selected=true]")).toContainText("Add the shared command palette");
  await fallback.getByRole("button", { name: "Use GitHub review" }).click();
  await expect(page.getByRole("dialog", { name: "Review quak/suite#1" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.keyboard.press("Shift+V");
  await expect(fallback).toBeVisible();
  await fallback.getByRole("button", { name: "Open on GitHub" }).click();
  await expect(fallback).toHaveCount(0);
  expect((await invokeCalls(page, "open_pr")).at(-1)?.args).toEqual({ url: "https://github.com/quak/suite/pull/1" });
  await expect(page.locator(".gh-pr-row[aria-selected=true]")).toContainText("Add the shared command palette");
});

test("manual refresh during background work forces fresh PR details", async ({ page }) => {
  await page.addInitScript(() => { (window as any).__GH_SEARCH_DELAY__ = 500; });
  await page.goto("/");
  await expect.poll(async () => (await invokeCalls(page, "search_prs")).length).toBe(1);
  await page.keyboard.press("r");
  await expect.poll(async () => (await invokeCalls(page, "search_prs")).length).toBeGreaterThan(1);
  const calls = await invokeCalls(page, "search_prs");
  expect((calls[0].args as any).forceRefresh).toBe(true);
  expect((calls[1].args as any).forceRefresh).toBe(true);
  await expect(page.locator(".gh-pr-row")).toHaveCount(2);
});

test("PR rows stack review status in a narrow list", async ({ page }) => {
  await page.goto("/");
  await page.locator(".gh-main").evaluate((element) => { (element as HTMLElement).style.width = "500px"; });
  const row = page.locator(".gh-pr-row[aria-selected=true]");
  await expect(row).toBeVisible();
  await expect(row).toHaveCSS("grid-template-columns", /^[\d.]+px$/);
  await expect(row.locator(".gh-pr-status")).toHaveCSS("flex-direction", "row");
  await expect(row.locator(".gh-pr-title")).toContainText("Add the shared command palette");
});

test("Shift+K opens the searchable command palette with Actions selected", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Shift+K");
  const palette = page.getByRole("dialog", { name: "Quick actions" });
  const search = palette.getByRole("textbox", { name: "Search commands" });
  await expect(search).toBeVisible();
  await expect(search).toBeFocused();
  await expect(palette.getByRole("button", { name: "Actions", exact: true })).toHaveAttribute("aria-pressed", "true");
  await search.fill("agent review");
  await expect(palette.getByRole("option")).toHaveCount(1);
  await expect(palette.getByRole("option")).toContainText("Copy agent review prompt");
});

test("copies an agent review prompt and keeps quick actions free of repository identifiers", async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await page.keyboard.press("Shift+Y");
  await expect(page.locator(".toast-message").filter({ hasText: "Agent review prompt copied" })).toBeVisible();
  const prompt = await page.evaluate(() => navigator.clipboard.readText());
  expect(prompt).toContain("quak review gh quak/suite#1");
  expect(prompt).toContain("Inspect the changed files");
  expect(prompt).toContain("Do not modify the codebase");

  await page.keyboard.press("K");
  const actions = page.getByRole("dialog", { name: "Quick actions" });
  await expect(actions).toBeVisible();
  await expect(actions).toContainText("Copy agent review prompt");
  await expect(actions).not.toContainText("quak/suite#1");
  await expect(actions.getByText("Shift", { exact: true }).first()).toBeVisible();
  await expect(actions.getByText("V", { exact: true })).toBeVisible();
});

test("shared command palette filters sections and runs refresh", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".gh-pr-row")).toHaveCount(2);
  const before = (await invokeCalls(page, "search_prs")).length;
  await page.keyboard.press("Meta+P");
  const dialog = page.getByRole("dialog", { name: "Command Palette" });
  const search = dialog.getByRole("textbox", { name: "Search commands" });
  await expect(search).toBeFocused();
  await expect(search).toHaveCSS("outline-style", "none");
  await expect(dialog).toHaveCSS("width", "672px");
  await expect(dialog).toHaveCSS("border-top-left-radius", "14px");
  await search.fill("sync");
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  expect((await invokeCalls(page, "search_prs")).length).toBe(before + 1);

  await page.keyboard.press("Meta+P");
  await page.keyboard.press("Tab");
  await dialog.getByRole("textbox", { name: "Search commands" }).fill("stacked");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("tab", { name: /Stacked/ })).toHaveAttribute("aria-selected", "true");
  await expect(dialog).toHaveCount(0);

  await page.keyboard.press("K");
  await expect(dialog).toHaveCSS("width", "340px");
  await expect(dialog.getByRole("textbox")).toHaveCount(0);
  await expect(dialog.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("j");
  await expect(dialog.getByRole("option").nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("k");
  await expect(dialog.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
  await expect(dialog.getByRole("option", { name: /Merge selected PR|Mark selected PR ready/ })).toBeVisible();
  await expect(dialog.getByRole("option", { name: /#1 Add the shared/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
});
