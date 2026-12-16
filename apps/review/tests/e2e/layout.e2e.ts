import { expect, test } from "@playwright/test";

test("a long file tree scrolls inside the workspace without moving the footer", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.addInitScript(() => {
    const largePatch = ["@@ -1 +1,1201 @@", "-old", "+new", ...Array.from({ length: 1200 }, (_, index) => ` const value${index} = ${index};`)].join("\n");
    const files = Array.from({ length: 120 }, (_, index) => ({
      path: `apps/platform-web/src/view/components/section-${index % 10}/nested-${index % 4}/File${index}.tsx`,
      status: "modified", additions: 1, deletions: 0,
      patch: index === 0 ? largePatch : "@@ -1 +1 @@\n-old\n+new",
    }));
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        transformCallback: (callback: unknown) => callback,
        invoke: async (command: string) => {
          if (command === "plugin:deep-link|get_current") return null;
          if (command === "load_appearance_settings") return { theme: "light", colorTheme: "github", primaryColor: null };
          if (command === "save_appearance_settings") return { theme: "light", colorTheme: "github", primaryColor: null };
          if (command === "plugin:event|listen") return 1;
          if (command === "plugin:event|unlisten") return null;
          if (command !== "load_github_review") throw new Error(`Unexpected command: ${command}`);
          return {
            repo: "owner/repo", number: 1, title: "Large review", body: "", author: "octocat", viewer: "octocat",
            headRef: "feature", baseRef: "main", url: "https://github.com/owner/repo/pull/1", comments: [], files,
          };
        },
      },
    });
  });
  await page.goto("/");
  expect(await page.getByRole("img", { name: "quak", exact: true }).evaluate((element) => element.getBoundingClientRect().height)).toBe(24);
  await expect(page.locator(".review-brand .quak-product-label")).toHaveText("review");
  await page.getByRole("textbox", { name: "Pull request", exact: true }).fill("owner/repo#1");
  await page.locator(".review-open-form").getByRole("button", { name: "Open review" }).click();
  await expect(page.locator(".review-statusbar")).toBeVisible();
  await expect(page.locator(".diff-row")).not.toHaveCount(0);
  expect(await page.locator(".diff-row").count()).toBeLessThan(60);
 await expect(page.locator(".diff-file-actions")).toHaveCSS("flex-wrap", "nowrap");
 const splitBox = await page.getByRole("button", { name: "Split", exact: true }).boundingBox();
 const unifiedBox = await page.getByRole("button", { name: "Unified", exact: true }).boundingBox();
 expect(splitBox && unifiedBox && Math.abs(splitBox.y - unifiedBox.y) < 1).toBe(true);
  await page.locator(".diff-code.added").click();
  await page.keyboard.press("c");
  const inputStarted = Date.now();
  await page.getByRole("textbox", { name: "Pending comment", exact: true }).pressSequentially("Responsive keyboard input");
  expect(Date.now() - inputStarted).toBeLessThan(4000);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Viewed/ }).click();
  await expect(page.locator(".review-tree-viewed")).toHaveCount(1);
  await expect(page.locator(".review-tree-viewed")).toHaveAttribute("title", /Viewed/);
  await page.getByRole("button", { name: /^Unview/ }).click();
  await expect(page.locator(".review-tree-viewed")).toHaveCount(0);
  await page.getByRole("button", { name: "Show flat file list", exact: true }).click();
  await expect(page.locator(".review-tree-file-flat")).toHaveCount(120);

  const initial = await page.evaluate(() => {
    const footer = document.querySelector(".review-statusbar")!.getBoundingClientRect();
    const workspace = document.querySelector(".review-workspace")!.getBoundingClientRect();
    const files = document.querySelector(".review-files")!.getBoundingClientRect();
    const scroller = document.querySelector(".review-file-tree")!;
    return {
      viewport: window.innerHeight, footerBottom: footer.bottom, footerTop: footer.top,
      workspaceBottom: workspace.bottom, filesBottom: files.bottom, sidebarWidth: files.width,
      clientHeight: scroller.clientHeight, scrollHeight: scroller.scrollHeight,
      documentHeight: document.documentElement.scrollHeight,
    };
  });
  expect(initial.footerBottom).toBeCloseTo(initial.viewport, 0);
  expect(initial.footerTop).toBeCloseTo(initial.workspaceBottom, 0);
  expect(initial.filesBottom).toBeCloseTo(initial.workspaceBottom, 0);
  expect(initial.sidebarWidth).toBe(340);
  expect(initial.scrollHeight).toBeGreaterThan(initial.clientHeight * 2);
  expect(initial.documentHeight).toBe(initial.viewport);

  await page.locator(".review-file-tree").evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await expect(page.locator(".review-tree-file-flat").last()).toBeInViewport();
  await expect.poll(() => page.locator(".review-statusbar").evaluate((element) => element.getBoundingClientRect().bottom)).toBe(1000);
  await page.setViewportSize({ width: 1440, height: 760 });
  await expect.poll(() => page.locator(".review-statusbar").evaluate((element) => element.getBoundingClientRect().bottom)).toBe(760);
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(760);
  await page.getByRole("treeitem", { name: /File1\.tsx/ }).click();
  await expect(page.locator(".diff-row")).toHaveCount(1);
  const smallDiff = await page.locator(".review-diff-focus").evaluate((element) => ({ client: element.clientHeight, scroll: element.scrollHeight }));
  expect(smallDiff.scroll).toBeLessThanOrEqual(smallDiff.client + 1);
  await page.locator(".review-diff-focus").evaluate((element) => { element.scrollTop = 100; });
  expect(await page.locator(".review-diff-focus").evaluate((element) => element.scrollTop)).toBe(0);
});
