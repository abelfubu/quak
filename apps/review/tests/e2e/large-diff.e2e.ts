import { expect, test } from "@playwright/test";

test("keeps keyboard navigation responsive while a 1000-line review loads and after reload", async ({ page }) => {
  await page.addInitScript(() => {
    let appearanceSettings = { theme: "dark", colorTheme: "github", primaryColor: null as string | null };
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        transformCallback: (callback: unknown) => callback,
        invoke: async (command: string, args?: { settings?: typeof appearanceSettings; repo?: string; number?: number }) => {
          if (command === "plugin:deep-link|get_current") return null;
          if (command === "load_appearance_settings") return appearanceSettings;
          if (command === "save_appearance_settings") return (appearanceSettings = args?.settings as typeof appearanceSettings);
          if (command === "plugin:event|listen") return 1;
          if (command === "plugin:event|unlisten") return null;
          if (command !== "load_github_review") throw new Error(`Unexpected command: ${command}`);
          const repo = args?.repo ?? "cli/cli";
          const number = args?.number ?? 123;
          if (number === 5000) {
            const review = {
              repo, number, title: "Large review", body: "", author: "octocat", viewer: "octocat",
              headRef: "feature", baseRef: "main", url: `https://github.com/${repo}/pull/${number}`, comments: [],
              files: [{ path: "src/large.ts", status: "modified", additions: 0, deletions: 0,
                patch: ["@@ -1,1000 +1,1000 @@", ...Array.from({ length: 1000 }, (_, index) => ` const value${index} = ${index};`)].join("\n") }],
            };
            const flags = window as unknown as { __releaseLongReview?: boolean; __resolveLongReview?: () => void };
            if (flags.__releaseLongReview) return review;
            return new Promise((resolve) => {
              flags.__resolveLongReview = () => { flags.__releaseLongReview = true; resolve(review); };
            });
          }
          return {
            repo, number, title: `Review ${repo}#${number}`, body: "", author: "octocat", viewer: "octocat",
            headRef: "feature", baseRef: "main", url: `https://github.com/${repo}/pull/${number}`, comments: [],
            files: [
              { path: "src/one.ts", status: "modified", additions: 1, deletions: 1, patch: "@@ -1 +1 @@\n-old\n+new" },
              { path: "src/nested/two.ts", status: "added", additions: 1, deletions: 0, patch: "@@ -0,0 +1 @@\n+two" },
            ],
          };
        },
      },
    });
  });

  await page.goto("/");
  await page.keyboard.press("Control+o");
  const open = async (source: string) => {
    await page.getByRole("textbox", { name: "Pull request", exact: true }).fill(source);
    await page.locator(".review-open-form").getByRole("button", { name: "Open review" }).click();
  };
  await open("cli/cli#123");
  await expect(page.locator(".diff-row")).not.toHaveCount(0);
  await page.keyboard.press("Meta+o");
  await open("large/repo#5000");
  await expect(page.getByRole("tab", { name: /Loading review/ })).toBeVisible();

  const focusStart = await page.evaluate(() => performance.now());
  for (let index = 0; index < 10; index++) await page.keyboard.press("Control+l");
  const focusElapsed = await page.evaluate((start) => performance.now() - start, focusStart);
  expect(focusElapsed).toBeLessThan(2000);
  await page.evaluate(() => (window as unknown as { __resolveLongReview: () => void }).__resolveLongReview());
  await expect(page.locator(".diff-row")).not.toHaveCount(0);
  expect(await page.locator(".diff-pane-left .diff-row").count()).toBeLessThan(60);
  await page.keyboard.press("Control+l");

  const navigationStart = await page.evaluate(() => performance.now());
  for (let index = 0; index < 10; index++) {
    await page.keyboard.press("h");
    await page.keyboard.press("l");
  }
  const navigationElapsed = await page.evaluate((start) => performance.now() - start, navigationStart);
  expect(navigationElapsed).toBeLessThan(3000);
  await expect(page.locator(".diff-row.selected").first()).toHaveClass(/right-active/);
  const reveal = await page.evaluate(() => {
    const scroller = document.querySelector(".diff-rows")!;
    const row = document.querySelector(".diff-row.selected[data-side='RIGHT']")!;
    const codes = row.querySelectorAll(".diff-code");
    const side = row.querySelector(".diff-line-number.selected").dataset.side;
    const code = side === "LEFT" ? codes[0] : codes[codes.length - 1];
    const gutter = row.querySelector(".diff-line-number.selected")!;
    const range = document.createRange();
    range.selectNodeContents(code);
    const content = range.getBoundingClientRect();
    const bounds = scroller.getBoundingClientRect();
    const gutterBounds = gutter.getBoundingClientRect();
    range.detach();
    return { contentRight: content.right, right: bounds.right, left: bounds.left, gutterLeft: gutterBounds.left, scrollTop: scroller.scrollTop };
  });
  expect(reveal.contentRight).toBeLessThanOrEqual(reveal.right + 1);
  expect(reveal.gutterLeft).toBeGreaterThanOrEqual(reveal.left);
  expect(reveal.scrollTop).toBe(0);

  await page.keyboard.press("Shift+g");
  await expect(page.locator(".diff-line-number.selected")).toHaveAttribute("data-line", "1000");
  await expect(page.locator(".diff-line-number.selected")).toBeFocused();
  await page.keyboard.press("s");
  await expect(page.locator(".diff-rows")).toHaveClass(/unified/);
  await expect(page.locator(".review-status-position")).toContainText("1000");
  await expect(page.locator(".diff-line-number.selected")).toHaveAttribute("data-line", "1000");
  await expect(page.locator(".diff-line-number.selected")).toBeFocused();
  await expect(page.locator(".diff-line-number.selected")).toBeInViewport();
  await page.keyboard.press("s");
  await expect(page.locator(".diff-rows")).toHaveClass(/diff-split/);
  await expect(page.locator(".diff-line-number.selected")).toBeFocused();
  expect(await page.locator(".diff-pane-left .diff-row").count()).toBeLessThan(60);
  await page.keyboard.press("c");
  const bottomCommentInput = page.getByRole("textbox", { name: "Pending comment", exact: true });
  await bottomCommentInput.fill("Bottom comment");
  await bottomCommentInput.press("Control+Enter");
  await page.keyboard.press("Shift+g");
  await expect(page.locator(".diff-line-number.selected")).toHaveAttribute("data-line", "1000");
  await expect(page.locator(".diff-line-number.selected")).toBeFocused();
  await expect(page.locator(".review-comment")).toContainText("Bottom comment");
  await page.keyboard.press("g");
  await page.keyboard.press("g");
  await expect(page.locator(".diff-line-number.selected")).toHaveAttribute("data-line", "1");
  await expect(page.locator(".diff-line-number.selected")).toBeFocused();
  expect(await page.locator(".diff-pane-left .diff-row").count()).toBeLessThan(60);
  await page.keyboard.press("Shift+g");
  await expect(page.locator(".diff-line-number.selected")).toHaveAttribute("data-line", "1000");
  await expect(page.locator(".diff-line-number.selected")).toBeFocused();
  for (let index = 0; index < 5; index += 1) await page.keyboard.press("k");
  await expect(page.locator(".diff-line-number.selected")).toHaveAttribute("data-line", "995");
  await page.keyboard.press("v");
  await expect(page.locator(".review-mode")).toHaveText("VISUAL");
  await page.keyboard.press("j");
  await expect(page.locator(".review-status-position")).toContainText("995–996");
  for (let index = 0; index < 4; index += 1) await page.keyboard.press("j");
  await expect(page.locator(".review-status-position")).toContainText("995–1000");
  await page.keyboard.press("v");
  await expect(page.getByLabel("Review inspector")).toHaveCount(0);
  await page.keyboard.press("i");
  await expect(page.getByLabel("Review inspector")).toBeVisible();
  await page.keyboard.press("i");
  await expect(page.getByLabel("Review inspector")).toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 1100 });
  await expect(page.locator(".review-status-position")).toContainText("995–1000");
  await expect(page.locator(".diff-line-number:focus")).toHaveAttribute("data-line", "1000");
  await expect(page.locator(".diff-line-number:focus")).toBeInViewport();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.keyboard.press("g");
  await page.keyboard.press("g");
  await expect(page.locator(".diff-line-number.selected")).toHaveAttribute("data-line", "1");
  await expect(page.locator(".diff-line-number.selected")).toBeFocused();

  await page.getByRole("button", { name: "Go to comment", exact: true }).click();
  await expect(page.locator(".review-comment")).toBeFocused();
  await expect(page.locator(".review-comment")).toBeInViewport();
  await page.keyboard.press("g");
  await page.keyboard.press("g");
  await expect(page.locator(".diff-line-number.selected")).toHaveAttribute("data-line", "1");
  await expect(page.locator(".diff-line-number.selected")).toBeFocused();

  await page.reload();
  await expect.poll(() => page.evaluate(() => typeof (window as any).__resolveLongReview)).toBe("function");
  await page.evaluate(() => (window as any).__resolveLongReview?.());
  await expect(page.locator(".diff-row")).not.toHaveCount(0);
  expect(await page.locator(".diff-pane-left .diff-row").count()).toBeLessThan(60);
  const reloadFocusStart = await page.evaluate(() => performance.now());
  for (let index = 0; index < 10; index++) await page.keyboard.press("Control+l");
  const reloadFocusElapsed = await page.evaluate((start) => performance.now() - start, reloadFocusStart);
  expect(reloadFocusElapsed).toBeLessThan(2000);
});
