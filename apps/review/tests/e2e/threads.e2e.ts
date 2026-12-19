import { expect, test } from "@playwright/test";

test("groups GitHub threads and preserves reply drafts until posting succeeds", async ({ page }) => {
  await page.addInitScript(() => {
    const root = { id: "1", path: "src/App.tsx", side: "RIGHT", line: 2, body: "Root comment", state: "submitted", author: "reviewer", createdAt: "2026-01-01T00:00:00Z" };
    const initialComments = [root, { ...root, id: "2", parentId: "1", body: "Existing reply", updatedAt: "2026-01-02T00:00:00Z" }];
    Object.assign(window, {
      __threadComments: JSON.parse(sessionStorage.getItem("__threadComments") ?? "null") ?? initialComments,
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
              repo: "owner/repo", number: 1, title: "Threads", body: "", author: "author", viewer: "reviewer",
              headRef: "feature", headSha: "abc", baseRef: "main", url: "", comments: (window as any).__threadComments,
              threads: [{ id: "thread-1", parentId: "1", resolved: false, outdated: false, comments: (window as any).__threadComments }],
              files: [{ path: "src/App.tsx", status: "modified", additions: 1, deletions: 1, patch: "@@ -1,2 +1,2 @@\n one\n-old\n+new" }],
            };
          }
          if (command === "load_github_threads") {
            return [{ id: "thread-1", parentId: "1", resolved: false, outdated: false, comments: (window as any).__threadComments }];
          }
          if (command === "reply_github_thread") {
            Object.assign(window, { __replyArgs: args });
            if ((window as any).__failNextReply) throw new Error("Simulated reply failure");
            (window as any).__threadComments.push({ ...root, id: "3", parentId: "1", body: args?.body, author: "reviewer", updatedAt: "2026-01-03T00:00:00Z" });
            sessionStorage.setItem("__threadComments", JSON.stringify((window as any).__threadComments));
            return { id: "thread-1", parentId: "1", resolved: false, outdated: false, comments: (window as any).__threadComments };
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
  await expect(page.locator("[data-thread-id=thread-1]")).toBeVisible();
  await expect(page.locator(".review-reply")).toContainText("Existing reply");
  await expect(page.locator(".review-comment-meta").first()).toContainText("1 reply");

  await page.locator("[data-thread-id=thread-1]").focus();
  await page.keyboard.press("r");
  let editor = page.getByRole("textbox", { name: "Reply to thread", exact: true });
  await editor.fill("New thread reply");
  await page.evaluate(() => { (window as any).__failNextReply = true; });
  await editor.press("Control+Enter");
  await expect(page.getByRole("alert")).toContainText("Simulated reply failure");
  await expect(editor).toHaveValue("New thread reply");

  await page.reload();
  editor = page.getByRole("textbox", { name: "Reply to thread", exact: true });
  await expect(editor).toHaveValue("New thread reply");

  await page.evaluate(() => { (window as any).__failNextReply = false; });
  await editor.press("Control+Enter");
  await expect(editor).toHaveCount(0);
  await expect(page.locator(".review-reply").last()).toContainText("New thread reply");
  await expect(page.locator(".review-comment-meta").first()).toContainText("2 replies");
  expect(await page.evaluate(() => (window as any).__replyArgs)).toMatchObject({ threadId: "thread-1", body: "New thread reply" });

  await page.reload();
  await expect(page.locator(".review-reply").last()).toContainText("New thread reply");
  await expect(page.locator(".review-comment-meta").first()).toContainText("2 replies");
});
