import { expect, test } from "./fixtures";

test("shows a spinning CI icon while checks run and respects reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => { (window as any).__GH_CI_RUNNING__ = true; });
  await page.goto("/");
  const selected = page.locator(".gh-pr-row[aria-selected=true]");
  await expect(selected).toContainText("1/3 CI");
  await expect(selected.locator(".gh-pr-review")).toHaveClass(/running/);
  await expect(selected.locator(".gh-ci-spinner")).toHaveCSS("animation-name", "gh-ci-spin");
  await expect(selected.locator(".gh-ci-spinner")).toHaveCount(1);
  await expect(selected.locator(".gh-pr-review svg")).toHaveCount(0);
  await expect(selected.locator(".gh-pr-review")).toHaveText("CI running");
  await expect(selected.locator(".gh-pr-ci")).toHaveText("1/3 CI");
  expect((await selected.textContent())?.match(/1\/3/g)).toHaveLength(1);
  await expect(page.locator(".gh-check-status")).toContainText("1/3 · PENDING");
  await expect(page.locator(".gh-check-status .gh-ci-spinner")).toHaveCSS("animation-name", "gh-ci-spin");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator(".gh-check-status .gh-ci-spinner")).toHaveCSS("animation-name", "none");
});

test("completed failed checks override stale pending state", async ({ page }) => {
  await page.addInitScript(() => { (window as any).__GH_CI_FAILED__ = true; });
  await page.goto("/");
  const selected = page.locator(".gh-pr-row[aria-selected=true]");
  await expect(selected.locator(".gh-pr-review")).toHaveText("1 check failing");
  await expect(selected.locator(".gh-pr-review")).not.toHaveClass(/running/);
  await expect(selected.locator(".gh-ci-spinner")).toHaveCount(0);
  await expect(selected.locator(".gh-pr-ci")).toHaveCount(0);
  const preview = page.locator(".gh-check-status");
  await expect(preview).toHaveText("37/38 · CI failing");
  await expect(preview.locator(".gh-ci-spinner")).toHaveCount(0);
});
