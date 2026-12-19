import { expect, test } from "@playwright/test";

test("shares patch requests across concurrent selections and caches visited files", async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, {
      __patchCalls: [],
      __TAURI_INTERNALS__: {
        transformCallback: (callback: unknown) => callback,
        invoke: async (command: string, args?: Record<string, unknown>) => {
          if (command === "plugin:deep-link|get_current") return null;
          if (command === "plugin:event|listen") return 1;
          if (command === "plugin:event|unlisten") return null;
          if (command === "load_appearance_settings") return { theme: "dark", colorTheme: "github", primaryColor: null };
          if (command === "save_appearance_settings") return args?.settings;
          if (command === "load_github_review") {
            return {
              repo: "owner/repo", number: 1, title: "Lazy patches", body: "", author: "octocat", viewer: "octocat",
              headRef: "feature", headSha: "abc", baseRef: "main", url: "", comments: [],
              files: [
                { path: "first.ts", status: "modified", additions: 1, deletions: 1 },
                { path: "second.ts", status: "modified", additions: 1, deletions: 1 },
              ],
            };
          }
          if (command === "load_github_patch_page") {
            (window as any).__patchCalls.push(args);
            return new Promise((resolve) => {
              (window as any).__resolvePatch = () => resolve({
                files: [
                  { path: "first.ts", status: "modified", additions: 1, deletions: 1, patch: "@@ -1 +1 @@\n-old\n+first" },
                  { path: "second.ts", status: "modified", additions: 1, deletions: 1, patch: "@@ -1 +1 @@\n-old\n+second" },
                ],
                nextCursor: null, hasNextPage: false,
              });
            });
          }
          throw new Error(`Unexpected command: ${command}`);
        },
      },
    });
  });
  await page.goto("/");
  await page.keyboard.press("Control+o");
  await page.getByRole("textbox", { name: "Pull request", exact: true }).fill("owner/repo#1");
  await page.locator(".review-open-form").getByRole("button", { name: "Open review" }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__patchCalls.length)).toBe(1);
  await page.getByRole("treeitem", { name: /second.ts/ }).click();
  await page.evaluate(() => (window as any).__resolvePatch());
  await expect(page.locator(".diff-code.added")).toContainText("second");
  expect(await page.evaluate(() => (window as any).__patchCalls)).toHaveLength(1);

  await page.getByRole("treeitem", { name: /first.ts/ }).click();
  await expect(page.locator(".diff-code.added")).toContainText("first");
  expect(await page.evaluate(() => (window as any).__patchCalls)).toHaveLength(1);
});
