import { test, expect } from "@playwright/test";

const patch = [
  "@@ -1,12 +1,14 @@",
  " import { createSignal } from \"solid-js\";",
  "-export const oldName = true;",
  "+export const newName = true;",
  `+export const longValue = "${"x".repeat(500)}";`,
  ...Array.from({ length: 100 }, (_, index) => ` const value${index} = ${index};`),
  "+export function review() {",
  "+  return newName;",
  "+}",
].join("\n");

test("closes the source dialog and shows loading while a deep link opens a new diff", async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).__TAURI_INTERNALS__ = {
      transformCallback: (callback: unknown) => callback,
      invoke: async (command: string, args?: any) => {
        if (command === "plugin:deep-link|get_current") return (window as any).__coldDeepLink || sessionStorage.getItem("__coldDeepLink") === "true" ? ["quak://review/open?source=github&repo=cli/cli&pr=123"] : null;
        if (command === "plugin:event|listen") return 1;
        if (command === "plugin:event|unlisten") return null;
        if (command === "load_appearance_settings") return { theme: "dark", colorTheme: "github", primaryColor: null };
        if (command === "load_github_review") {
          if ((window as any).__deepLinkLoading || sessionStorage.getItem("__deepLinkLoading") === "true") await new Promise((resolve) => { (window as any).__resolveDeepLink = resolve; });
          const number = args?.number ?? 122;
          return {
            repo: "cli/cli", number, title: `Interactive PR ${number}`, body: "Review fixture", author: "octocat", viewer: "octocat",
            headRef: "feature/review", headSha: `sha-${number}`, baseRef: "main", url: `https://github.com/cli/cli/pull/${number}`, comments: [],
            files: [{ path: "src/review.ts", oldPath: undefined, status: "modified", additions: 1, deletions: 0, patch: "@@ -1 +1 @@\n-old\n+new" }],
          };
        }
        throw new Error(`Unexpected command: ${command}`);
      },
    };
  });
  await page.goto("/");
  await page.keyboard.press("Control+o");
  await page.getByRole("textbox", { name: "Pull request", exact: true }).fill("cli/cli#122");
  await page.locator(".review-open-form").getByRole("button", { name: "Open review" }).click();
  await expect(page.getByRole("tab", { name: /#122 · Interactive PR 122/ })).toBeVisible();
  await page.keyboard.press("Meta+o");
  const dialog = page.getByRole("dialog", { name: "Open GitHub pull request" });
  await expect(dialog).toBeVisible();
  await page.evaluate(() => { (window as any).__deepLinkLoading = true; });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("quak:deep-link", { detail: "quak://review/open?source=github&repo=cli/cli&pr=123" })));
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".review-loading")).toBeVisible();
  await expect(page.getByText("Loading review…", { exact: true })).toBeVisible();
  await page.evaluate(() => { (window as any).__resolveDeepLink?.(); });
  await expect(page.getByRole("tab", { name: /#123 · Interactive PR 123/ })).toBeVisible();
  await expect(page.locator(".review-loading")).toHaveCount(0);
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.setItem("__coldDeepLink", "true");
    sessionStorage.setItem("__deepLinkLoading", "true");
  });
  await page.reload();
  await expect(page.getByRole("dialog", { name: "Open GitHub pull request" })).toHaveCount(0);
  await expect(page.locator(".review-loading")).toBeVisible();
  await page.evaluate(() => { (window as any).__resolveDeepLink?.(); });
  await expect(page.getByRole("tab", { name: /#123 · Interactive PR 123/ })).toBeVisible();
});

test("loads a review, renders the mockup, and supports review shortcuts", async ({ page }) => {
  await page.addInitScript(({ reviewPatch }) => {
    let appearanceSettings = { theme: "dark", colorTheme: "github", primaryColor: null as string | null, primaryColorLight: "#000000", primaryColorDark: "#ffffff" };
    const internals = {
      transformCallback: (callback: unknown) => callback,
      invoke: async (command: string, args?: { submission?: unknown; commentId?: number; body?: string; settings?: typeof appearanceSettings }) => {
        if (command === "plugin:deep-link|get_current") return null;
        if (command === "plugin:event|listen") return 1;
        if (command === "plugin:event|unlisten") return null;
        if (command === "load_appearance_settings") return { ...appearanceSettings, ...(window as any).__REVIEW_REMOTE_APPEARANCE__ };
        if (command === "save_appearance_settings") {
          appearanceSettings = args?.settings as typeof appearanceSettings;
          Object.assign(window, { __reviewAppearanceSave: appearanceSettings });
          return appearanceSettings;
        }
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
        const delay = (window as unknown as { __REVIEW_LOAD_DELAY__?: number }).__REVIEW_LOAD_DELAY__;
        if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
        return {
          repo: "cli/cli", number: 123, title: "Interactive PR list", body: "Review fixture",
          author: "octocat", viewer: "octocat", headRef: "feature/review", headSha: "feature/review", baseRef: "main",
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
  await page.keyboard.press("Control+o");
  const pullRequestInput = page.getByRole("textbox", { name: "Pull request", exact: true });
  await expect(pullRequestInput).toHaveAttribute("autocomplete", "off");
  await expect(pullRequestInput).toHaveAttribute("autocorrect", "off");
  await expect(pullRequestInput).toHaveAttribute("autocapitalize", "off");
  await expect(pullRequestInput).toHaveAttribute("spellcheck", "false");
  await pullRequestInput.fill("cli/cli#123");
  await page.evaluate(() => { (window as unknown as { __REVIEW_LOAD_DELAY__: number }).__REVIEW_LOAD_DELAY__ = 600; });
  await page.locator(".review-open-form").getByRole("button", { name: "Open review" }).click();
  await expect(page.locator(".review-loading")).toBeVisible();
  const loadingFooterBounds = await page.getByLabel("Review status").boundingBox();
  expect(loadingFooterBounds).not.toBeNull();
  expect(Math.round(loadingFooterBounds!.y + loadingFooterBounds!.height)).toBe(await page.evaluate(() => window.innerHeight));
  await expect(page.getByRole("tab", { name: /#123 · Interactive PR list/ })).toBeVisible();
  await page.getByRole("tab", { name: /#123 · Interactive PR list/ }).focus();
  await expect(page.getByRole("tab", { name: /#123 · Interactive PR list/ })).toHaveCSS("outline-style", "none");
  await page.keyboard.press("Control+h");
  await expect(page.getByText("src/components/Review.tsx").first()).toBeVisible();
  await expect(page.locator(".diff-row")).not.toHaveCount(0);
  await expect(page.getByRole("treeitem", { name: /^src/ })).toBeVisible();
  await expect(page.getByRole("treeitem", { name: /^components/ })).toBeVisible();
  await expect(page.getByRole("tree")).toBeFocused();
  await page.getByRole("button", { name: "Show flat file list", exact: true }).click();
  await expect(page.locator(".tree-label-detail", { hasText: "src/components" })).toBeVisible();
  await expect(page.getByRole("treeitem", { name: "components", exact: true })).toHaveCount(0);
  await page.keyboard.press("t");
  await expect(page.getByRole("treeitem", { name: /^components/ })).toBeVisible();
  await expect(page.locator(".tree-label-detail", { hasText: "src/components" })).toHaveCount(0);
  await expect(page.locator(".diff-code.added")).not.toHaveCount(0);
  await expect(page.locator(".diff-highlight")).not.toHaveCount(0);
  const renderedRows = await page.locator(".diff-code").count();
  const highlightedRows = await page.locator(".diff-highlight").count();
  expect(highlightedRows).toBeLessThan(renderedRows);
  await expect(page.locator(".diff-inline-item").first()).toHaveCSS("content-visibility", "visible");
  await expect(page.locator(".review-diff-focus")).toHaveCSS("overflow-anchor", "none");
  const footerBounds = await page.getByLabel("Review status").boundingBox();
  expect(footerBounds).not.toBeNull();
  expect(Math.round(footerBounds!.y + footerBounds!.height)).toBe(await page.evaluate(() => window.innerHeight));
  await expect(page.locator(".review-mode")).toHaveText("NORMAL");
  await expect(page.getByLabel("Keyboard shortcuts")).toContainText("comment");
  expect(await page.locator("body").evaluate((element) => getComputedStyle(element).fontFamily)).toContain("Geist");
  expect(await page.locator(".diff-rows").evaluate((element) => getComputedStyle(element).fontFamily)).toContain("Geist Mono");
  expect(await page.locator(".diff-highlight code").first().evaluate((element) => getComputedStyle(element).fontFamily)).toContain("Geist Mono");
expect(await page.locator(".review-file-tree .tree-row").first().evaluate((element) => getComputedStyle(element).fontSize)).toBe("13px");
expect(await page.locator(".review-file-tree .tree-row").first().evaluate((element) => getComputedStyle(element).fontFamily)).toContain("Geist Mono");
expect(await page.locator(".review-file-tree .tree-row").first().evaluate((element) => getComputedStyle(element).lineHeight)).toBe(await page.locator(".diff-rows").evaluate((element) => getComputedStyle(element).lineHeight));
  expect(await page.evaluate(async () => (await document.fonts.load('12px "Geist"'))[0]?.status)).toBe("loaded");
  expect(await page.evaluate(async () => (await document.fonts.load('12px "Geist Mono"'))[0]?.status)).toBe("loaded");
  await page.keyboard.press("Meta+,");
  const settingsDialog = page.getByRole("dialog", { name: "Settings" });
  await expect(settingsDialog).toBeVisible();
  await settingsDialog.getByRole("button", { name: "Light", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  const lightAction = await page.locator(".review-mode").evaluate((element) => {
    const style = getComputedStyle(element);
    return { color: style.color, background: style.backgroundColor, primary: getComputedStyle(document.documentElement).getPropertyValue("--primary") };
  });
  expect(lightAction.color).toBe("rgb(255, 255, 255)");
  expect(lightAction.background).toBe("rgb(0, 0, 0)");
  await expect.poll(() => page.evaluate(() => (window as any).__reviewAppearanceSave?.theme)).toBe("light");
  await settingsDialog.getByLabel("Light accent color", { exact: true }).evaluate((input: HTMLInputElement) => {
    input.value = "#3b82f6";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settingsDialog.getByLabel("Dark accent color", { exact: true }).evaluate((input: HTMLInputElement) => {
    input.value = "#f8fafc";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect.poll(() => page.evaluate(() => (window as any).__reviewAppearanceSave?.primaryColorLight)).toBe("#3b82f6");
  await expect.poll(() => page.evaluate(() => (window as any).__reviewAppearanceSave?.primaryColorDark)).toBe("#f8fafc");
  await page.emulateMedia({ colorScheme: "light" });
  await page.evaluate(() => {
    (window as any).__REVIEW_REMOTE_APPEARANCE__ = { theme: "system", colorTheme: "catppuccin", primaryColor: null };
    window.dispatchEvent(new Event("focus"));
  });
  await expect(page.locator("html")).toHaveAttribute("data-color-theme", "catppuccin");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue("--primary"))).toBe("#3b82f6");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue("--primary"))).toBe("#f8fafc");
  await page.keyboard.press("Escape");
  await expect(settingsDialog).toHaveCount(0);
  await page.screenshot({ path: "/tmp/quak-review-mockup.png", fullPage: true });

  await page.getByRole("button", { name: "Unified", exact: true }).click();
  await expect(page.locator(".diff-rows")).toHaveClass(/unified/);
  await page.getByRole("button", { name: "Split", exact: true }).click();
  await page.keyboard.press("Control+l");
  await page.keyboard.press("j");
  await expect(page.locator(".diff-line-number.selected")).toHaveAttribute("data-side", "RIGHT");
  await expect(page.locator(".review-status-position")).toContainText("RIGHT");
  await expect(page.locator(".diff-column-labels .side-active")).toContainText("RIGHT");
  await page.keyboard.press("h");
  await expect(page.locator(".diff-line-number.selected")).toHaveAttribute("data-side", "LEFT");
  await expect(page.locator(".review-status-position")).toContainText("LEFT");
  await expect(page.locator(".diff-column-labels .side-active")).toContainText("LEFT");
  await expect(page.locator(".diff-column-labels .side-active")).toHaveCSS("border-top-color", /rgb/);
  await expect(page.locator(".diff-column-labels")).toHaveCSS("border-bottom-width", "0px");
  await expect(page.locator(".diff-line-number.selected")).toHaveCSS("border-bottom-width", "0px");
  await expect(page.locator(".diff-row.selected").first()).toHaveCSS("box-shadow", "none");
  await page.keyboard.press("j");
  await expect(page.locator(".diff-line-number.selected")).toHaveAttribute("data-side", "LEFT");
  await page.keyboard.press("l");
  await expect(page.locator(".diff-line-number.selected")).toHaveAttribute("data-side", "RIGHT");
  await expect(page.locator(".diff-row.selected").first()).toHaveClass(/right-active/);
  await page.keyboard.press("h");
  await expect(page.locator(".diff-line-number.selected")).toHaveAttribute("data-side", "LEFT");
  await page.keyboard.press("l");
  await expect(page.locator(".diff-line-number.selected")).toHaveAttribute("data-side", "RIGHT");
  await expect(page.getByLabel("Keyboard shortcuts")).toContainText("side");
  await page.keyboard.press("Escape");
  await page.keyboard.press("x");
  await expect(page.getByRole("button", { name: /Unview/ })).toBeVisible();
  await page.keyboard.press("Control+j");
  const rowPositions = await page.locator(".diff-row").evaluateAll((rows) => rows.slice(0, 2).map((row) => row.getBoundingClientRect().y));
  expect(rowPositions[1]).toBeGreaterThan(rowPositions[0]);
  await expect.poll(() => page.locator(".diff-rows").evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await page.keyboard.press("i");
  await expect(page.getByLabel("Review inspector")).toBeVisible();
  await page.keyboard.press("i");
  await expect(page.getByLabel("Review inspector")).toHaveCount(0);
  await page.keyboard.press("f");
  await expect(page.locator(".review-files")).toHaveCount(0);
  await page.keyboard.press("f");
  await expect(page.locator(".review-files")).toBeVisible();

  await page.locator(".diff-code.added").first().click();
  const reviewTab = page.locator(".review-tabs [role=tab]").first();
  await expect(reviewTab).not.toContainText("Pending");
  await page.keyboard.press("v");
  await expect(page.locator(".review-mode")).toHaveText("VISUAL");
  await page.keyboard.press("v");
  await expect(page.locator(".review-mode")).toHaveText("NORMAL");
  await page.keyboard.press("c");
  await expect(page.locator(".review-mode")).toHaveText("INSERT");
  await expect(page.getByLabel("Keyboard shortcuts")).toContainText("save");
  const pendingCommentInput = page.getByRole("textbox", { name: "Pending comment", exact: true });
  await expect(pendingCommentInput).toHaveAttribute("autocomplete", "off");
  await expect(pendingCommentInput).toHaveAttribute("autocorrect", "off");
  await expect(pendingCommentInput).toHaveAttribute("autocapitalize", "off");
  await expect(pendingCommentInput).toHaveAttribute("spellcheck", "false");
  await pendingCommentInput.fill("First draft");
  await page.getByRole("button", { name: "Add comment", exact: true }).click();
  await expect(page.locator(".review-mode")).toHaveText("NORMAL");
  await expect(page.locator(".review-comment")).toContainText("First draft");
  await expect(page.locator(".diff-comment-dot")).toHaveCount(0);
  await expect(page.locator(".diff-line-number.has-comments").first()).toHaveCSS("box-shadow", /rgb/);
  const rightFeedback = page.locator(".diff-inline-feedback.right");
  await expect(rightFeedback).toBeVisible();
  await expect(page.locator(".diff-inline-feedback.left")).toHaveCount(0);
  await page.getByRole("button", { name: "Go to comment", exact: true }).click();
  await expect(page.getByRole("button", { name: "Go to comment", exact: true }).locator(".kbd")).toContainText("C");
  await expect(page.getByLabel("Review inspector")).toBeVisible();
  await expect(page.locator(".review-comment")).toBeFocused();
  await page.getByRole("button", { name: "Review pending (1)", exact: true }).click();
  await expect(page.getByLabel("Pending review")).toBeFocused();
  await page.keyboard.press("Shift+C");
  await expect(page.locator(".review-comment")).toBeFocused();
  await page.keyboard.press("Shift+P");
  await expect(page.getByLabel("Pending review")).toBeFocused();
  await expect(rightFeedback).toHaveCSS("border-radius", "0px");
  await expect(rightFeedback).toHaveCSS("margin-top", "0px");
  const feedbackBounds = await rightFeedback.evaluate((element) => { const box = element.getBoundingClientRect(); return { x: box.x, right: box.right }; });
  const commentedRow = page.locator(".diff-row:has(.diff-line-number.has-comments)").first();
  const rightGutter = await commentedRow.locator("button[data-side=RIGHT]").evaluate((element) => element.getBoundingClientRect().x);
  const rightCode = await commentedRow.locator(".diff-code").last().evaluate((element) => element.getBoundingClientRect().right);
  expect(feedbackBounds.x).toBeCloseTo(rightGutter, 0);
  expect(feedbackBounds.right).toBeCloseTo(rightCode, 0);
  await page.getByRole("button", { name: "Unified", exact: true }).click();
  await expect(page.locator(".diff-inline-feedback.unified-feedback")).toBeVisible();
  await expect(rightFeedback).toHaveCount(0);
  await page.getByRole("button", { name: "Split", exact: true }).click();
  await expect(rightFeedback).toBeVisible();

  await page.locator("button.diff-line-number[data-side=LEFT][data-line='1']").click();
  await page.keyboard.press("c");
  await page.getByRole("textbox", { name: "Pending comment", exact: true }).fill("Left-side draft");
  await page.getByRole("button", { name: "Add comment", exact: true }).click();
  const leftFeedback = page.locator(".diff-inline-feedback.left");
  await expect(leftFeedback).toContainText("Left-side draft");
  await expect(rightFeedback).toContainText("First draft");
  await leftFeedback.getByRole("button", { name: /Delete/ }).click();
  await expect(leftFeedback).toHaveCount(0);
  await page.locator("button.diff-line-number[data-side=RIGHT][data-line='2']").click();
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
  await expect(page.locator(".review-comment")).toContainText("Persist this note");
  await expect(page.locator(".diff-line-number.has-comments")).toHaveCount(1);
  await page.keyboard.press("Shift+Enter");
  await page.getByRole("textbox", { name: "Review summary", exact: true }).fill("Needs work");
  await page.getByRole("combobox", { name: "Review decision", exact: true }).click();
  await page.getByRole("option", { name: "Request changes", exact: true }).click();
  await page.evaluate(() => Object.assign(window, { __failNextSubmission: true }));
  await page.getByRole("button", { name: /Publish review/ }).click();
  await expect(page.getByRole("dialog", { name: "Submit GitHub review" }).getByRole("alert")).toContainText("Simulated GitHub failure");
  await expect(page.locator(".review-comment")).toContainText("Persist this note");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("quak.review.comments.v1")!)["github:cli/cli#123"].length)).toBe(1);
  await page.getByRole("button", { name: /Publish review/ }).click();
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
  await expect(page.locator(".diff-row")).not.toHaveCount(0);
  await expect(page.locator(".review-comment")).toHaveCount(0);

  await page.keyboard.press("Control+l");
  await page.keyboard.press("j");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+ArrowDown");
  await expect(page.locator(".diff-pane-left .diff-row.selected")).toHaveCount(3);
  await page.keyboard.press("c");
  await expect(page.locator(".review-comment-anchor")).toHaveText("New lines 1–3");
  await page.getByRole("textbox", { name: "Pending comment", exact: true }).fill("Keyboard range");
  await page.getByRole("textbox", { name: "Pending comment", exact: true }).press("Control+Enter");
  await expect(page.locator(".review-comment")).toContainText("New lines 1–3");
  await expect(page.locator(".review-comment")).toContainText("Keyboard range");
  await expect(page.getByRole("button", { name: "Select new line 3", exact: true })).toBeFocused();

  await page.reload();
  await expect(page.locator(".review-comment")).toContainText("New lines 1–3");
  await page.locator(".review-comment").focus();
  await page.keyboard.press("Shift+Backspace");
  await expect(page.locator(".review-comment")).toHaveCount(0);

  await page.locator(".diff-pane-right .diff-row").first().locator(".diff-code").click();
  await page.getByRole("button", { name: "Select new line 3", exact: true }).click({ modifiers: ["Shift"] });
  await expect(page.locator(".diff-pane-right .diff-row.selected")).toHaveCount(3);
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
  await expect(page.locator("button.diff-line-number.selected")).toBeFocused();
  await page.keyboard.press("v");
  await expect(page.getByLabel("Vim mode")).toHaveText("VISUAL");
  await page.keyboard.press("j");
  await page.keyboard.press("j");
  await expect(page.locator(".diff-pane-left .diff-row.selected")).toHaveCount(3);
  await page.keyboard.press("c");
  await expect(page.locator(".review-comment-anchor")).toHaveText("New lines 1–3");
  await page.keyboard.press("Escape");
  await expect(page.getByText("VISUAL", { exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator(".diff-row.selected")).toHaveCount(0);

  await page.getByPlaceholder("Filter files…").fill("README");
  await expect(page.getByRole("treeitem", { name: /README.md/ })).toBeVisible();
  await expect(page.getByRole("treeitem", { name: /Review.tsx/ })).toHaveCount(0);

  await page.getByPlaceholder("Filter files…").fill("");
  await page.getByRole("treeitem", { name: /review\.ts/ }).click();
  await expect(page.locator(".diff-file-name code")).toHaveText("src/stores/review.ts");
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest(".review-diff-focus"))).toBe(true);
  await page.keyboard.press("Shift+j");
  await expect(page.locator(".diff-file-name code")).toHaveText("README.md");
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest(".review-diff-focus"))).toBe(true);
  await page.keyboard.press("Shift+k");
  await expect(page.locator(".diff-file-name code")).toHaveText("src/stores/review.ts");
  for (let index = 0; index < 2; index++) {
    await page.keyboard.press("Shift+j");
    await expect(page.locator(".diff-file-name code")).toHaveText("README.md");
    await page.keyboard.press("Shift+j");
    await expect(page.locator(".diff-file-name code")).toHaveText("src/components/Review.tsx");
    await page.keyboard.press("Shift+j");
    await expect(page.locator(".diff-file-name code")).toHaveText("src/stores/review.ts");
    await page.keyboard.press("Shift+k");
    await expect(page.locator(".diff-file-name code")).toHaveText("src/components/Review.tsx");
    await page.keyboard.press("Shift+k");
    await expect(page.locator(".diff-file-name code")).toHaveText("README.md");
    await page.keyboard.press("Shift+k");
    await expect(page.locator(".diff-file-name code")).toHaveText("src/stores/review.ts");
  }

  await page.keyboard.press("Control+o");
  await page.getByRole("textbox", { name: "Pull request", exact: true }).fill("other/repo#456");
  await page.locator(".review-open-form").getByRole("button", { name: "Open review" }).click();
  const reviewTabs = page.locator(".review-tabs [role=tab]");
  await expect(reviewTabs).toHaveCount(2);
  await expect(reviewTabs.nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Control+l");
  await page.keyboard.press("Shift+H");
  await expect(reviewTabs.nth(0)).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest(".review-diff-focus"))).toBe(true);
  await page.keyboard.press("Shift+L");
  await expect(reviewTabs.nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Shift+L");
  await expect(reviewTabs.nth(0)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Shift+H");
  await expect(reviewTabs.nth(1)).toHaveAttribute("aria-selected", "true");
});

test("opens an agent handoff and returns comment-only feedback", async ({ page }) => {
  await page.addInitScript(() => {
    let appearanceSettings = { theme: "dark", colorTheme: "github", primaryColor: null as string | null };
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        transformCallback: (callback: unknown) => callback,
        invoke: async (command: string, args?: Record<string, unknown>) => {
          if (command === "plugin:deep-link|get_current") return null;
          if (command === "load_appearance_settings") return appearanceSettings;
          if (command === "save_appearance_settings") return (appearanceSettings = args?.settings as typeof appearanceSettings);
          if (command === "plugin:event|listen") return 1;
          if (command === "plugin:event|unlisten") return null;
          if (command === "submit_agent_review") {
            Object.assign(window, { __agentSubmission: args?.submission });
            return { id: "agent-feedback:example", path: "/tmp/example.feedback.json" };
          }
          if (command !== "load_agent_review") throw new Error(`Unexpected command: ${command}`);
          const artifact = {
            id: "agent:example", title: "Example agent handoff",
            source: { kind: "agent", reviewId: "example", origin: "quak-agent" },
            base: { sha: "main", label: "main" }, head: { sha: "agent-head", label: "agent-work" },
            files: [{ path: "src/example.ts", status: "modified", additions: 1, deletions: 1 }],
            comments: [], capabilities: { approve: true, requestChanges: true, submitComments: true },
            patches: { "src/example.ts": "@@ -1 +1 @@\n-oldCall();\n+newCall();" },
          };
          return { ...artifact, ...(window as any).__REVIEW_AGENT_UPDATE__ };
        },
      },
    });
  });
  await page.goto("/");
  await expect(page.getByText("No reviews open!")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Open GitHub pull request" })).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("quak:deep-link", {
    detail: "quak://review/open?source=agent&review=example&origin=quak-agent",
  })));
  await expect(page.getByRole("tab", { name: /agent handoff/i })).toBeVisible();
  await expect(page.locator(".review-source-strip")).toContainText("Agent");
  await page.locator(".diff-code.added").click();
  await page.keyboard.press("c");
  await page.getByRole("textbox", { name: "Pending comment", exact: true }).fill("Agent feedback");
  await page.getByRole("button", { name: "Add comment", exact: true }).click();
  await page.evaluate(() => {
    (window as any).__REVIEW_AGENT_UPDATE__ = {
      title: "Updated agent handoff",
      files: [
        { path: "src/example.ts", status: "modified", additions: 1, deletions: 1 },
        { path: "src/new-file.ts", status: "added", additions: 2, deletions: 0 },
      ],
      patches: {
        "src/example.ts": "@@ -1 +1 @@\n-oldCall();\n+newCall();",
        "src/new-file.ts": "@@ -0,0 +1,2 @@\n+first();\n+second();",
      },
    };
  });
  await expect(page.locator(".review-source-strip")).toContainText("Updated agent handoff", { timeout: 7000 });
  await expect(page.getByRole("treeitem", { name: /new-file\.ts/ })).toBeVisible();
  await expect(page.locator(".review-comment")).toContainText("Agent feedback");
  await page.keyboard.press("Meta+w");
  const closeDialog = page.getByRole("dialog", { name: "Close review?" });
  await expect(closeDialog).toBeVisible();
  await expect(closeDialog).toContainText("restored when you reopen");
  await page.keyboard.press("Escape");
  await expect(closeDialog).toHaveCount(0);
  await page.keyboard.press("Meta+w");
  await closeDialog.getByRole("button", { name: "Close review", exact: true }).click();
  await expect(page.getByRole("tab", { name: /agent handoff/i })).toHaveCount(0);
  await expect(page.getByText("No reviews open!")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Open GitHub pull request" })).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("quak:deep-link", {
    detail: "quak://review/open?source=agent&review=example&origin=quak-agent",
  })));
  await expect(page.locator(".review-comment")).toContainText("Agent feedback");
  await page.locator(".diff-code.added").first().click();
  await page.keyboard.press("c");
  await page.getByRole("textbox", { name: "Pending comment", exact: true }).fill("Unsaved editor");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("quak.review.drafts.v1"))).toContain("Unsaved editor");
  expect(await page.evaluate(() => localStorage.getItem("quak.review.workspace.v1"))).not.toContain("Unsaved editor");
  await page.reload();
  await expect(page.getByRole("tab", { name: /agent handoff/i })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Pending comment", exact: true })).toHaveValue("Unsaved editor");
  await expect(page.getByRole("dialog", { name: "Open GitHub pull request" })).toHaveCount(0);
  await expect(page.locator(".review-comment")).toContainText("Agent feedback");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Shift+Enter");
  const feedbackDialog = page.getByRole("dialog", { name: "Send agent feedback" });
  await expect(feedbackDialog).toBeVisible();
  const reviewSummary = feedbackDialog.getByRole("textbox", { name: "Review summary", exact: true });
  await expect(reviewSummary).toBeFocused();
  await expect(feedbackDialog.getByRole("button", { name: /Cancel/ })).toContainText("Esc");
  await expect(feedbackDialog.getByRole("button", { name: /Send feedback/ }).locator("kbd svg")).toBeVisible();
  await expect(feedbackDialog.getByRole("button", { name: /Send feedback/ })).toContainText("⌘");
  await expect(page.getByRole("option", { name: "Approve", exact: true })).toHaveCount(0);
  await reviewSummary.fill("Reviewed from the keyboard");
  await page.keyboard.press("Control+Enter");
  await expect.poll(() => page.evaluate(() => (window as unknown as { __agentSubmission?: { event: string; commitId: string; comments: unknown[] } }).__agentSubmission?.event)).toBe("comment");
  const submission = await page.evaluate(() => (window as unknown as { __agentSubmission: { commitId: string; comments: unknown[] } }).__agentSubmission);
  expect(submission.commitId).toBe("agent-head");
  expect(submission.comments).toHaveLength(1);
  await page.keyboard.press("Meta+w");
  await expect(page.getByRole("tab", { name: /agent handoff/i })).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Close review?" })).toHaveCount(0);
  await expect(page.getByText("No reviews open!")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Open GitHub pull request" })).toHaveCount(0);
});
