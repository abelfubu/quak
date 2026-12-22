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
  expect(await page.locator(".review-brand").getByRole("img", { name: "quak", exact: true }).evaluate((element) => element.getBoundingClientRect().height)).toBe(24);
  await expect(page.locator(".review-brand .quak-product-label")).toHaveText("review");
  await expect(page.getByText("No reviews open!")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Open GitHub pull request" })).toHaveCount(0);
  await expect(page.locator(".review-empty-content > .empty-state")).toHaveCSS("flex", "0 0 auto");
  const centered = await page.evaluate(() => {
    const parent = document.querySelector(".review-empty")!.getBoundingClientRect();
    const content = document.querySelector(".review-empty-content")!.getBoundingClientRect();
    return Math.abs((parent.top + parent.height / 2) - (content.top + content.height / 2));
  });
  expect(centered).toBeLessThan(2);
  await expect(page.locator(".review-header .kbd")).toContainText("⌘O");
  await page.keyboard.press("Control+o");
  await expect(page.getByRole("dialog", { name: "Open GitHub pull request" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Open GitHub pull request" })).toHaveCount(0);
  await page.keyboard.press("Control+o");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Open GitHub pull request" })).toHaveCount(0);
  await page.keyboard.press("Control+o");
  await page.getByRole("textbox", { name: "Pull request", exact: true }).fill("owner/repo#1");
  await page.locator(".review-open-form").getByRole("button", { name: "Open review" }).click();
  await expect(page.locator(".review-statusbar")).toBeVisible();
  await expect(page.locator(".diff-row")).not.toHaveCount(0);
  const rowMetrics = await page.evaluate(() => ({
    gaps: [...document.querySelectorAll<HTMLElement>(".diff-pane-left .diff-inline-item")].map((wrapper) => {
      const row = wrapper.querySelector<HTMLElement>(".diff-row");
      return row ? wrapper.getBoundingClientRect().height - row.getBoundingClientRect().height : 0;
    }),
    bottomPadding: getComputedStyle(document.querySelector<HTMLElement>(".diff-rows.has-split-panes")!).paddingBottom,
  }));
  expect(Math.max(...rowMetrics.gaps)).toBeLessThanOrEqual(1);
  expect(rowMetrics.bottomPadding).toBe("0px");
  await expect(page.locator(".diff-rows")).toHaveCSS("scrollbar-width", "thin");
  expect(await page.evaluate(() => {
    for (const sheet of document.styleSheets) {
      for (const rule of sheet.cssRules) {
        if (rule instanceof CSSStyleRule && rule.selectorText.includes("::-webkit-scrollbar:vertical")) return rule.style.width;
      }
    }
    return "";
  })).toBe("4px");
  const horizontalScroll = await page.evaluate(() => {
    const scroller = document.querySelector<HTMLElement>(".diff-rows")!;
    const left = document.querySelector<HTMLElement>(".diff-pane-left")!;
    const right = document.querySelector<HTMLElement>(".diff-pane-right")!;
    left.querySelector<HTMLElement>(".diff-code")!.textContent = "x".repeat(500);
    const top = scroller.scrollTop;
    const hasOverflow = left.scrollWidth > left.clientWidth;
    const equalWidth = Math.abs(left.clientWidth - right.clientWidth) <= 1;
    const halfWidth = Math.abs(left.clientWidth - scroller.clientWidth / 2) <= 2;
    left.dispatchEvent(new WheelEvent("wheel", { deltaY: 120, shiftKey: true, bubbles: true, cancelable: true }));
    const horizontal = left.scrollLeft;
    const synchronized = right.scrollLeft === left.scrollLeft && left.scrollLeft > 0;
    const bars = document.querySelector<HTMLElement>(".diff-horizontal-scrollbars")!.getBoundingClientRect();
    const footer = document.querySelector<HTMLElement>(".review-statusbar")!.getBoundingClientRect();
    const pinned = Math.abs(bars.bottom - footer.top) <= 1;
    const outerUnchanged = scroller.scrollLeft === 0;
    const verticalUnchanged = scroller.scrollTop === top;
    return { horizontal, hasOverflow, equalWidth, halfWidth, synchronized, pinned, outerUnchanged, verticalUnchanged };
  });
  expect(horizontalScroll.horizontal).toBeGreaterThan(0);
  expect(horizontalScroll.hasOverflow).toBe(true);
  expect(horizontalScroll.equalWidth).toBe(true);
  expect(horizontalScroll.halfWidth).toBe(true);
  expect(horizontalScroll.synchronized).toBe(true);
  expect(horizontalScroll.pinned).toBe(true);
  expect(horizontalScroll.outerUnchanged).toBe(true);
  expect(horizontalScroll.verticalUnchanged).toBe(true);
  await page.waitForTimeout(40);
  const draggedScroll = await page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>('[aria-label="Original horizontal scrollbar"]')!;
    bar.scrollLeft = 180;
    bar.dispatchEvent(new Event("scroll"));
    return {
      bar: bar.scrollLeft,
      left: document.querySelector<HTMLElement>(".diff-pane-left")!.scrollLeft,
      right: document.querySelector<HTMLElement>(".diff-pane-right")!.scrollLeft,
    };
  });
  expect(draggedScroll.bar).toBe(180);
  expect(draggedScroll.left).toBe(180);
  expect(draggedScroll.right).toBe(180);
  await expect(page.locator(".review-file-type-icon").first()).toBeVisible();
  expect(await page.locator(".review-file-type-icon").count()).toBeGreaterThan(100);
  await expect(page.locator('[data-file-path="apps/platform-web/src/view/components/section-0/nested-0/File0.tsx"]')).toHaveAttribute("data-file-type", "react");
  expect(await page.locator(".diff-pane-left .diff-row").count()).toBeLessThan(60);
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
  const fileLabel = page.locator(".review-tree-file .tree-label").first();
  const unviewedLabelX = (await fileLabel.boundingBox())?.x;
  await page.getByRole("button", { name: /^Viewed/ }).click();
  await expect(page.locator(".review-tree-viewed")).toHaveCount(1);
  await expect(page.locator(".review-tree-viewed")).toHaveAttribute("title", /Viewed/);
  expect((await fileLabel.boundingBox())?.x).toBe(unviewedLabelX);
  await page.getByRole("button", { name: /^Unview/ }).click();
  await expect(page.locator(".review-tree-viewed")).toHaveCount(0);
  expect((await fileLabel.boundingBox())?.x).toBe(unviewedLabelX);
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

  const resizer = page.getByRole("separator", { name: "Resize file sidebar" });
  const handle = await resizer.boundingBox();
  expect(handle).not.toBeNull();
  await page.mouse.move(handle!.x + 3, handle!.y + 180);
  await page.mouse.down();
  await page.mouse.move(handle!.x + 43, handle!.y + 180);
  await page.mouse.up();
  await expect.poll(() => page.locator(".review-files").evaluate((element) => element.getBoundingClientRect().width)).toBe(380);
  await resizer.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => page.locator(".review-files").evaluate((element) => element.getBoundingClientRect().width)).toBe(396);
  await page.reload();
  await expect(page.locator(".review-files")).toBeVisible();
  await expect.poll(() => page.locator(".review-files").evaluate((element) => element.getBoundingClientRect().width)).toBe(396);

  await page.locator(".review-file-tree").evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await expect(page.locator(".review-tree-file-flat").last()).toBeInViewport();
  await expect.poll(() => page.locator(".review-statusbar").evaluate((element) => element.getBoundingClientRect().bottom)).toBe(1000);
  await page.setViewportSize({ width: 1440, height: 760 });
  await expect.poll(() => page.locator(".review-statusbar").evaluate((element) => element.getBoundingClientRect().bottom)).toBe(760);
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(760);
  await page.getByRole("treeitem", { name: /File1\.tsx/ }).click();
  await expect(page.locator(".diff-pane-left .diff-row")).toHaveCount(1);
  const smallDiff = await page.locator(".diff-rows").evaluate((element) => ({ client: element.clientHeight, scroll: element.scrollHeight }));
  expect(smallDiff.scroll).toBeLessThanOrEqual(smallDiff.client + 1);
  await page.locator(".diff-rows").evaluate((element) => { element.scrollTop = 100; });
  expect(await page.locator(".diff-rows").evaluate((element) => element.scrollTop)).toBe(0);
});
