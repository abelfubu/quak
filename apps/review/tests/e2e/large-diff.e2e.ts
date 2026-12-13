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
  await expect(page.locator(".diff-row")).toHaveCount(1000);

  const navigationStart = await page.evaluate(() => performance.now());
  for (let index = 0; index < 10; index++) {
    await page.keyboard.press("h");
    await page.keyboard.press("l");
  }
  const navigationElapsed = await page.evaluate((start) => performance.now() - start, navigationStart);
  expect(navigationElapsed).toBeLessThan(3000);

  await page.reload();
  await expect.poll(() => page.evaluate(() => typeof (window as any).__resolveLongReview)).toBe("function");
  await page.evaluate(() => (window as any).__resolveLongReview?.());
  await expect(page.locator(".diff-row")).toHaveCount(1000);
  const reloadFocusStart = await page.evaluate(() => performance.now());
  for (let index = 0; index < 10; index++) await page.keyboard.press("Control+l");
  const reloadFocusElapsed = await page.evaluate((start) => performance.now() - start, reloadFocusStart);
  expect(reloadFocusElapsed).toBeLessThan(2000);
});
