import { expect, test } from "@playwright/test";

test("marks a pending comment stale after refresh and prevents submission", async ({ page }) => {
  await page.addInitScript(() => {
    let revision = 0;
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        transformCallback: (callback: unknown) => callback,
        invoke: async (command: string, args?: Record<string, unknown>) => {
          if (command === "plugin:deep-link|get_current") return null;
          if (command === "plugin:event|listen") return 1;
          if (command === "plugin:event|unlisten") return null;
          if (command === "load_appearance_settings") return { theme: "dark", colorTheme: "github", primaryColor: null };
          if (command === "save_appearance_settings") return args?.settings;
          if (command !== "load_github_review") throw new Error(`Unexpected command: ${command}`);
          const patch = revision++ === 0 ? "@@ -1,2 +1,2 @@\n one\n target" : "@@ -1,2 +1,2 @@\n one\n other";
          return {
            repo: "owner/repo", number: 1, title: "Refresh anchors", body: "", author: "octocat", viewer: "octocat",
            headRef: "feature", headSha: revision === 1 ? "old" : "new", baseRef: "main", url: "", comments: [],
            files: [{ path: "src/a.ts", status: "modified", additions: 1, deletions: 1, patch }],
          };
        },
      },
    });
  });
  await page.goto("/");
  await page.keyboard.press("Control+o");
  await page.getByRole("textbox", { name: "Pull request", exact: true }).fill("owner/repo#1");
  await page.locator(".review-open-form").getByRole("button", { name: "Open review" }).click();
  await expect(page.locator(".diff-code").filter({ hasText: "target" }).first()).toBeVisible();
  await page.keyboard.press("Control+l");
  await page.keyboard.press("j");
  await page.keyboard.press("j");
  await page.keyboard.press("c");
  const commentInput = page.getByRole("textbox", { name: "Pending comment", exact: true });
  await commentInput.fill("Check this");
  await commentInput.press("Control+Enter");
  await expect(page.locator(".review-comment")).toContainText("Check this");

  await page.keyboard.press("Shift+r");
  await expect.poll(() => page.evaluate(() => document.querySelector(".review-statusbar")?.textContent)).toContain("NORMAL");
  await page.keyboard.press("i");
  await expect(page.getByLabel("Review inspector").locator(".review-comment-pending")).toHaveText("Needs review");
  await page.keyboard.press("Shift+Enter");
  const dialog = page.getByRole("dialog", { name: "Submit GitHub review" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("alert")).toContainText("could not be matched");
  await expect(dialog.getByRole("button", { name: "Publish review" })).toBeDisabled();
});
