import { test, expect } from "./fixtures";

test("renders sanitized GitHub Markdown with Shiki and Mermaid", async ({ page }) => {
  await page.addInitScript(() => { (window as any).__GH_MARKDOWN__ = true; });
  await page.goto("/");
  await expect(page.locator(".gh-preview-title h1")).toHaveCSS("font-size", "16px");
  await expect(page.locator(".gh-preview-title h1")).toHaveCSS("font-family", /mono/i);
  const description = page.locator(".gh-description-box .markdown-body");
  await expect(description.getByRole("heading", { name: "Release notes", level: 1 })).toBeVisible();
  await expect(description.getByText("Safe", { exact: true })).toBeVisible();
  await expect(description.locator('pre code span[style*="color"]').first()).toHaveAttribute("style", /color:/);
  await expect(description.locator(".markdown-mermaid svg")).toBeVisible({ timeout: 15000 });
  await expect(description.locator("script, [onerror]")).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__markdownXss)).toBeUndefined();
  const link = description.getByRole("link", { name: "Documentation" });
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", /noopener/);
  await link.click();
  await expect.poll(() => page.evaluate(() => (window as any).__GH_CALLS__.some((call: any) => call.cmd === "open_pr" && call.args.url === "https://example.com"))).toBe(true);
});
