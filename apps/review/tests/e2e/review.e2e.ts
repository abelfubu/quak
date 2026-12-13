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
      invoke: async (command: string) => {
        if (command === "plugin:deep-link|get_current") return null;
        if (command !== "load_github_review") throw new Error(`Unexpected command: ${command}`);
        return {
          repo: "cli/cli", number: 123, title: "Interactive PR list", body: "Review fixture",
          author: "octocat", headRef: "feature/review", baseRef: "main",
          url: "https://github.com/cli/cli/pull/123",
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
  await expect(page.getByRole("tab", { name: /Interactive PR list/ })).toBeVisible();
  await expect(page.getByText("src/components/Review.tsx").first()).toBeVisible();
  await expect(page.locator(".diff-row")).not.toHaveCount(0);
  await expect(page.locator(".diff-code.added")).not.toHaveCount(0);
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
  await page.keyboard.press("c");
  await page.getByRole("textbox", { name: "Pending comment", exact: true }).fill("First draft");
  await page.getByRole("button", { name: "Add comment", exact: true }).click();
  await expect(page.locator(".review-comment")).toContainText("First draft");
  await page.screenshot({ path: "/tmp/quak-review-inline-comments.png", fullPage: true });
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("textbox", { name: "Edit pending comment", exact: true }).fill("Persist this note");
  await page.getByRole("button", { name: "Update comment", exact: true }).click();
  await expect(page.locator(".review-comment")).toContainText("Persist this note");

  await page.reload();
  await page.getByRole("textbox", { name: "Pull request", exact: true }).fill("cli/cli#123");
  await page.locator(".review-open-form").getByRole("button", { name: "Open review" }).click();
  await expect(page.locator(".review-comment")).toContainText("Persist this note");
  await expect(page.locator(".diff-comment-dot")).toHaveCount(1);
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.locator(".review-comment")).toHaveCount(0);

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
  await page.getByRole("button", { name: "Delete", exact: true }).click();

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
  await page.keyboard.press("G");
  await expect(page.locator(".diff-row").last()).toHaveClass(/selected/);
  await page.keyboard.press("g");
  await page.keyboard.press("g");
  await expect(page.locator(".diff-row").first()).toHaveClass(/selected/);
  await page.keyboard.press("v");
  await expect(page.getByText("VISUAL", { exact: true })).toBeVisible();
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
