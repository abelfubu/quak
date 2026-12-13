import { test, expect } from "@playwright/test";

const patch = [
  "@@ -1,12 +1,14 @@",
  " import { createSignal } from \"solid-js\";",
  "-export const oldName = true;",
  "+export const newName = true;",
  ...Array.from({ length: 100 }, (_, index) => ` const value${index} = ${index};`),
  "+export function review() {",
  "+  return newName;",
  "+}",
].join("\n");

test("loads a review, renders the mockup, and supports review shortcuts", async ({ page }) => {
  await page.addInitScript(({ reviewPatch }) => {
    const internals = {
      invoke: async (command: string, args?: { submission?: unknown; commentId?: number; body?: string }) => {
        if (command === "plugin:deep-link|get_current") return null;
        if (command === "submit_github_review") {
          Object.assign(window, { __reviewSubmission: args?.submission });
          const fail = (window as unknown as { __failNextSubmission?: boolean }).__failNextSubmission;
          Object.assign(window, { __failNextSubmission: false });
          if (fail) throw new Error("Simulated GitHub failure");
          const submission = args?.submission as { comments: Record<string, unknown>[] };
          Object.assign(window, { __submittedComments: submission.comments.map((comment, index) => ({ ...comment, id: `${index + 1}`, state: "submitted", author: "octocat", createdAt: "2026-01-01T00:00:00Z" })) });
          return { id: "review-1", url: "https://github.com/cli/cli/pull/123#pullrequestreview-1" };
        }
        if (command === "update_github_comment") {
          Object.assign(window, { __updatedComment: { id: args?.commentId, body: args?.body } });
          const comments = (window as unknown as { __submittedComments?: Record<string, unknown>[] }).__submittedComments ?? [];
          Object.assign(window, { __submittedComments: comments.map((comment) => comment.id === String(args?.commentId) ? { ...comment, body: args?.body } : comment) });
          return null;
        }
        if (command === "delete_github_comment") {
          Object.assign(window, { __deletedCommentId: args?.commentId });
          const comments = (window as unknown as { __submittedComments?: Record<string, unknown>[] }).__submittedComments ?? [];
          Object.assign(window, { __submittedComments: comments.filter((comment) => comment.id !== String(args?.commentId)) });
          return null;
        }
        if (command !== "load_github_review") throw new Error(`Unexpected command: ${command}`);
        return {
          repo: "cli/cli", number: 123, title: "Interactive PR list", body: "Review fixture",
          author: "octocat", viewer: "octocat", headRef: "feature/review", baseRef: "main",
          url: "https://github.com/cli/cli/pull/123",
          comments: (window as unknown as { __submittedComments?: unknown[] }).__submittedComments ?? [],
          files: [
            { path: "src/components/Review.tsx", oldPath: undefined, status: "modified", additions: 5, deletions: 1, patch: reviewPatch },
            { path: "src/stores/review.ts", oldPath: undefined, status: "added", additions: 20, deletions: 0, patch: reviewPatch },
            { path: "README.md", oldPath: undefined, status: "modified", additions: 2, deletions: 1, patch: reviewPatch },
          ],
        };
      },
    };
    Object.assign(window, { __TAURI_INTERNALS__: internals });
  }, { reviewPatch: patch });

  await page.goto("/");
  await page.getByRole("textbox", { name: "Pull request", exact: true }).fill("cli/cli#123");
  await page.locator(".review-open-form").getByRole("button", { name: "Open review" }).click();
  await expect(page.getByRole("tab", { name: /cli\/cli#123/ })).toBeVisible();
  await expect(page.getByText("src/components/Review.tsx").first()).toBeVisible();
  await expect(page.locator(".diff-row")).not.toHaveCount(0);
  await expect(page.getByRole("treeitem", { name: /^src/ })).toBeVisible();
  await expect(page.getByRole("treeitem", { name: /^components/ })).toBeVisible();
  await page.getByRole("button", { name: "Show flat file list", exact: true }).click();
  await expect(page.locator(".tree-label-detail", { hasText: "src/components" })).toBeVisible();
  await expect(page.getByRole("treeitem", { name: "components", exact: true })).toHaveCount(0);
  await page.keyboard.press("t");
  await expect(page.getByRole("treeitem", { name: /^components/ })).toBeVisible();
  await expect(page.locator(".tree-label-detail", { hasText: "src/components" })).toHaveCount(0);
  await expect(page.locator(".diff-code.added")).not.toHaveCount(0);
  await expect(page.locator(".review-mode")).toHaveText("NORMAL");
  await expect(page.getByLabel("Keyboard shortcuts")).toContainText("comment");
  expect(await page.locator("body").evaluate((element) => getComputedStyle(element).fontFamily)).toContain("Geist");
  expect(await page.locator(".diff-rows").evaluate((element) => getComputedStyle(element).fontFamily)).toContain("Geist Mono");
  expect(await page.locator(".diff-highlight code").first().evaluate((element) => getComputedStyle(element).fontFamily)).toContain("Geist Mono");
  expect(await page.evaluate(async () => (await document.fonts.load('12px "Geist"'))[0]?.status)).toBe("loaded");
  expect(await page.evaluate(async () => (await document.fonts.load('12px "Geist Mono"'))[0]?.status)).toBe("loaded");
  await page.screenshot({ path: "/tmp/quak-review-mockup.png", fullPage: true });

  await page.getByRole("button", { name: "Unified", exact: true }).click();
  await expect(page.locator(".diff-rows")).toHaveClass(/unified/);
  await page.getByRole("button", { name: "Split", exact: true }).click();
  await page.keyboard.press("x");
  await expect(page.getByRole("button", { name: /Unview/ })).toBeVisible();
  await page.keyboard.press("Control+j");
  const rowPositions = await page.locator(".diff-row").evaluateAll((rows) => rows.slice(0, 2).map((row) => row.getBoundingClientRect().y));
  expect(rowPositions[1]).toBeGreaterThan(rowPositions[0]);
  await expect.poll(() => page.locator(".review-diff-focus").evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await page.keyboard.press("i");
  await expect(page.getByLabel("Review inspector")).toBeVisible();
  await page.keyboard.press("i");
  await expect(page.getByLabel("Review inspector")).toHaveCount(0);
  await page.keyboard.press("f");
  await expect(page.locator(".review-files")).toHaveCount(0);
  await page.keyboard.press("f");
  await expect(page.locator(".review-files")).toBeVisible();

  await page.locator(".diff-code.added").first().click();
  await page.keyboard.press("v");
  await expect(page.locator(".review-mode")).toHaveText("VISUAL");
  await page.keyboard.press("v");
  await expect(page.locator(".review-mode")).toHaveText("NORMAL");
  await page.keyboard.press("c");
  await expect(page.locator(".review-mode")).toHaveText("INSERT");
  await expect(page.getByLabel("Keyboard shortcuts")).toContainText("save");
  await page.getByRole("textbox", { name: "Pending comment", exact: true }).fill("First draft");
  await page.getByRole("button", { name: "Add comment", exact: true }).click();
  await expect(page.locator(".review-mode")).toHaveText("NORMAL");
  await expect(page.locator(".review-comment")).toContainText("First draft");
  await expect(page.locator(".diff-comment-dot")).toHaveCount(0);
  await expect(page.locator(".diff-line-number.has-comments").first()).toHaveCSS("box-shadow", /rgb/);
  const feedbackWidth = await page.locator(".diff-inline-feedback").evaluate((element) => element.getBoundingClientRect().width);
  const viewportWidth = await page.locator(".review-diff-focus").evaluate((element) => element.clientWidth);
  expect(feedbackWidth).toBeGreaterThan(viewportWidth * 0.75);
  await page.screenshot({ path: "/tmp/quak-review-inline-comments.png", fullPage: true });
  await page.keyboard.press("e");
  await page.getByRole("textbox", { name: "Edit pending comment", exact: true }).fill("Persist this note");
  await page.getByRole("button", { name: "Update comment", exact: true }).click();
  await expect(page.locator(".review-comment")).toContainText("Persist this note");
  await page.keyboard.press("Shift+Backspace");
  await expect(page.locator(".review-comment")).toHaveCount(0);
  await page.keyboard.press("c");
  await page.getByRole("textbox", { name: "Pending comment", exact: true }).fill("Persist this note");
  await page.getByRole("button", { name: "Add comment", exact: true }).click();

  await page.reload();
  await page.getByRole("textbox", { name: "Pull request", exact: true }).fill("cli/cli#123");
  await page.locator(".review-open-form").getByRole("button", { name: "Open review" }).click();
  await expect(page.locator(".review-comment")).toContainText("Persist this note");
  await expect(page.locator(".diff-line-number.has-comments")).toHaveCount(1);
  await page.keyboard.press("Shift+Enter");
  await page.getByRole("textbox", { name: "Review summary", exact: true }).fill("Needs work");
  await page.getByRole("combobox", { name: "Review decision", exact: true }).click();
  await page.getByRole("option", { name: "Request changes", exact: true }).click();
  await page.evaluate(() => Object.assign(window, { __failNextSubmission: true }));
  await page.getByRole("button", { name: "Publish review", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Simulated GitHub failure");
  await expect(page.locator(".review-comment")).toContainText("Persist this note");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("quak.review.comments.v1")!)["github:cli/cli#123"].length)).toBe(1);
  await page.getByRole("button", { name: "Publish review", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Submit GitHub review" })).toHaveCount(0);
  await expect(page.locator(".review-comment")).toContainText("Persist this note");
  await expect(page.locator(".review-comment-pending.submitted")).toContainText("@octocat · Submitted");
  await expect(page.getByRole("button", { name: "Edit", exact: false })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Delete", exact: false })).toHaveCount(1);
  await page.locator(".review-comment").focus();
  await page.keyboard.press("e");
  await page.getByRole("textbox", { name: "Edit submitted comment", exact: true }).fill("Updated on GitHub");
  await page.getByRole("button", { name: "Update on GitHub", exact: true }).click();
  await expect(page.locator(".review-comment")).toContainText("Updated on GitHub");
  expect(await page.evaluate(() => (window as unknown as { __updatedComment: { id: number; body: string } }).__updatedComment)).toEqual({ id: 1, body: "Updated on GitHub" });
  await page.locator(".review-comment").focus();
  await page.keyboard.press("Shift+Backspace");
  await expect(page.getByRole("dialog", { name: "Delete GitHub comment?" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.locator(".review-comment")).toContainText("Updated on GitHub");
  await page.locator(".review-comment").focus();
  await page.keyboard.press("Shift+Backspace");
  await page.getByRole("button", { name: "Delete comment", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Delete GitHub comment?" })).toHaveCount(0);
  await expect(page.locator(".review-comment")).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __deletedCommentId: number }).__deletedCommentId)).toBe(1);
  await expect(page.getByRole("textbox", { name: "Edit submitted comment", exact: true })).toHaveCount(0);
  await expect(page.locator(".review-submitted")).toHaveText("Submitted");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("quak.review.comments.v1")!)["github:cli/cli#123"].length)).toBe(0);
  const submission = await page.evaluate(() => (window as unknown as { __reviewSubmission: { event: string; commitId: string; comments: unknown[] } }).__reviewSubmission);
  expect(submission).toMatchObject({ event: "request-changes", commitId: "feature/review" });
  expect(submission.comments).toHaveLength(1);

  await page.reload();
  await page.getByRole("textbox", { name: "Pull request", exact: true }).fill("cli/cli#123");
  await page.locator(".review-open-form").getByRole("button", { name: "Open review" }).click();
  await expect(page.locator(".review-comment")).toHaveCount(0);

  await page.keyboard.press("Control+l");
  await page.keyboard.press("j");
  await page.keyboard.press("Shift+j");
  await page.keyboard.press("Shift+ArrowDown");
  await expect(page.locator(".diff-row.selected")).toHaveCount(3);
  await page.keyboard.press("c");
  await expect(page.locator(".review-comment-anchor")).toHaveText("New lines 1–3");
  await page.getByRole("textbox", { name: "Pending comment", exact: true }).fill("Keyboard range");
  await page.keyboard.press("Control+Enter");
  await expect(page.locator(".review-comment")).toContainText("New lines 1–3");
  await expect(page.locator(".review-comment")).toContainText("Keyboard range");
  await expect(page.getByRole("button", { name: "Select new line 3", exact: true })).toBeFocused();

  await page.reload();
  await page.getByRole("textbox", { name: "Pull request", exact: true }).fill("cli/cli#123");
  await page.locator(".review-open-form").getByRole("button", { name: "Open review" }).click();
  await expect(page.locator(".review-comment")).toContainText("New lines 1–3");
  await page.locator(".review-comment").focus();
  await page.keyboard.press("Shift+Backspace");
  await expect(page.locator(".review-comment")).toHaveCount(0);

  await page.locator(".diff-row").first().locator(".diff-code").last().click();
  await page.getByRole("button", { name: "Select new line 3", exact: true }).click({ modifiers: ["Shift"] });
  await expect(page.locator(".diff-row.selected")).toHaveCount(3);
  await page.keyboard.press("c");
  await expect(page.locator(".review-comment-anchor")).toHaveText("New lines 1–3");
  await page.keyboard.press("Escape");
  await expect(page.locator(".review-comment-editor")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator(".diff-row.selected")).toHaveCount(0);

  await page.keyboard.press("Control+l");
  await expect(page.locator(".review-diff-focus")).toBeFocused();
  await page.keyboard.press("Shift+g");
  await expect(page.locator(".diff-row").last()).toHaveClass(/selected/);
  await expect(page.locator(".diff-row").last().locator(".diff-line-number").last()).toHaveCSS("outline-style", "none");
  await expect(page.locator(".diff-row").last().locator(".diff-code").last()).toHaveCSS("background-image", /linear-gradient/);
  await page.locator(".review-source-strip").click();
  await expect(page.locator(".diff-row").last()).toHaveClass(/selected/);
  await expect(page.locator(".diff-row").last().locator(".diff-code").last()).toHaveCSS("background-image", /linear-gradient/);
  await page.keyboard.press("Control+l");
  await page.keyboard.press("g");
  await expect(page.locator(".review-pending-chord")).toHaveText("g…");
  await page.keyboard.press("g");
  await expect(page.locator(".review-pending-chord")).toHaveCount(0);
  await expect(page.locator(".diff-row").first()).toHaveClass(/selected/);
  await page.keyboard.press("v");
  await expect(page.getByLabel("Vim mode")).toHaveText("VISUAL");
  await page.keyboard.press("j");
  await page.keyboard.press("j");
  await expect(page.locator(".diff-row.selected")).toHaveCount(3);
  await page.keyboard.press("c");
  await expect(page.locator(".review-comment-anchor")).toHaveText("New lines 1–3");
  await page.keyboard.press("Escape");
  await expect(page.getByText("VISUAL", { exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator(".diff-row.selected")).toHaveCount(0);

  await page.getByPlaceholder("Filter files…").fill("README");
  await expect(page.getByRole("treeitem", { name: /README.md/ })).toBeVisible();
  await expect(page.getByRole("treeitem", { name: /Review.tsx/ })).toHaveCount(0);
});
