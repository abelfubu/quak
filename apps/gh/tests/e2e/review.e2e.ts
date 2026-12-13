import { test, expect, invokeCalls } from "./fixtures";

test("v submits a review with a body and selected inline thread reply", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("option", { name: /Add the shared command palette/ }).click();
  await page.keyboard.press("v");
  const dialog = page.getByRole("dialog", { name: /Review quak\/suite#1/ });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("combobox", { name: "Review event" }).click();
  await page.getByRole("option", { name: "Request changes", exact: true }).click();
  await dialog.getByRole("textbox", { name: "Review body" }).fill("Please use the shared primitive.");
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: /Submit review/ }).click();
  await expect(dialog).toHaveCount(0);
  const calls = await invokeCalls(page, "submit_review");
  expect(calls).toHaveLength(1);
  expect(calls[0].args).toMatchObject({ repo: "quak/suite", number: 1, event: "REQUEST_CHANGES", body: "Please use the shared primitive." });
  expect(calls[0].args.comments[0]).toMatchObject({ path: "src/App.tsx", line: 42, threadId: "thread-1", inReplyTo: 100 });
  expect(await page.evaluate(() => localStorage.getItem("quak.gh.review-body.quak/suite#1"))).toBeNull();
});

test("review failures stay visible and retain the body draft", async ({ page }) => {
  await page.addInitScript(() => { (window as any).__GH_FAIL_REVIEW__ = true; });
  await page.goto("/");
  await page.getByRole("option", { name: /Add the shared command palette/ }).click();
  await page.keyboard.press("v");
  const dialog = page.getByRole("dialog", { name: /Review quak\/suite#1/ });
  await dialog.getByRole("textbox", { name: "Review body" }).fill("A review comment");
  await dialog.getByRole("button", { name: /Submit review/ }).click();
  await expect(dialog.getByRole("alert")).toContainText("GitHub review failed");
  expect(await page.evaluate(() => localStorage.getItem("quak.gh.review-body.quak/suite#1"))).toBe("A review comment");
});

test("quak gh deep links select the PR and open its action palette", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("quak:gh-open", { detail: "quak://gh/open?repo=quak/suite&number=1" })));
  const palette = page.getByRole("dialog", { name: "Command Palette" });
  await expect(palette).toBeVisible();
  await expect(palette.getByRole("option", { name: /Approve selected PR/ })).toBeVisible();
  await expect(page.locator(".gh-pr-row[aria-selected=\"true\"]")).toHaveAttribute("data-pr-id", "quak/suite#1");
});
