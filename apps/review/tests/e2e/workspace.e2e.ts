import { expect, test } from "@playwright/test";

test("restores open tabs, selected file, tree, and diff preferences after reload", async ({ page }) => {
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
  await page.getByRole("button", { name: "Show flat file list", exact: true }).click();
  await page.getByRole("button", { name: "Unified", exact: true }).click();
  await page.getByRole("button", { name: "Hide WS", exact: true }).click();
  await page.getByRole("treeitem", { name: /two.ts/ }).click();
  await expect(page.locator(".diff-file-name code")).toHaveText("src/nested/two.ts");

  await page.keyboard.press("Meta+o");
  await open("other/repo#456");
  await expect(page.locator(".review-tabs [role=tab]")).toHaveCount(2);
  await page.locator(".review-tabs [role=tab]").first().click();
  await expect(page.locator(".diff-rows")).toHaveClass(/unified/);

  await page.reload();
  await expect(page.locator(".review-tabs [role=tab]")).toHaveCount(2);
  await expect(page.locator(".review-tabs [role=tab]").first()).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".diff-rows")).toHaveClass(/unified/);
  await expect(page.getByRole("button", { name: "Show WS", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Show folder tree", exact: true })).toBeVisible();
  await expect(page.locator(".diff-file-name code")).toHaveText("src/nested/two.ts");
  await expect(page.getByRole("dialog", { name: "Open GitHub pull request" })).toHaveCount(0);
});
