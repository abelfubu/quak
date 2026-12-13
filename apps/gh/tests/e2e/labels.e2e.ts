import { test, expect, invokeCalls } from "./fixtures";

test("Shift+L adds multiple labels with old-inbox search and Space behavior", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("option", { name: /Add the shared command palette/ }).click();
  const before = (await invokeCalls(page, "search_prs")).length;
  await page.keyboard.press("Shift+L");

  const dialog = page.getByRole("dialog", { name: /Add labels/ });
  await expect(dialog).toBeVisible();
  const search = dialog.getByRole("textbox", { name: "Labels" });
  await expect(search).toBeFocused();
  await expect(dialog.getByRole("option", { name: /^bug/ })).toBeVisible();

  await search.fill("needs");
  await search.press("Space");
  await expect(search).toHaveValue("needs ");
  await expect(dialog.locator(".multi-select-count")).toHaveText("0 selected");

  await search.fill("cafe");
  await expect(dialog.getByRole("option", { name: /^Café/ })).toBeVisible();
  await search.fill("");
  await search.press("Space"); // bug
  await search.press("ArrowDown");
  await search.press("Space"); // needs review
  await expect(dialog.locator(".multi-select-count")).toHaveText("2 selected");
  await search.press("Enter");

  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".toast-message").filter({ hasText: "Added 2 labels to quak/suite#1" })).toBeVisible();
  const edits = await invokeCalls(page, "add_labels");
  expect(edits).toHaveLength(1);
  expect(edits[0].args).toMatchObject({ labels: ["bug", "needs review"] });
  await expect.poll(async () => (await invokeCalls(page, "search_prs")).length).toBe(before + 1);
});

test("label cancellation and load failures never edit a pull request", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("option", { name: /Add the shared command palette/ }).click();
  await page.keyboard.press("Shift+L");
  await expect(page.getByRole("dialog", { name: /Add labels/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: /Add labels/ })).toHaveCount(0);

  await page.evaluate(() => { (window as any).__GH_FAIL_LABEL_LIST__ = true; });
  await page.keyboard.press("Shift+L");
  await expect(page.getByRole("alert")).toContainText("Could not list repository labels");
  expect(await invokeCalls(page, "add_labels")).toHaveLength(0);
});

test("label mutation failure stays visible without refreshing or retrying", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("option", { name: /Add the shared command palette/ }).click();
  await page.evaluate(() => { (window as any).__GH_FAIL_LABELS__ = true; });
  const before = (await invokeCalls(page, "search_prs")).length;
  await page.keyboard.press("Shift+L");
  const dialog = page.getByRole("dialog", { name: /Add labels/ });
  const search = dialog.getByRole("textbox", { name: "Labels" });
  await expect(dialog.getByRole("option", { name: /^bug/ })).toBeVisible();
  await search.press("Space");
  await search.press("Enter");
  await expect(dialog.getByRole("alert")).toContainText("GitHub rejected the labels");
  await expect(dialog).toBeVisible();
  expect(await invokeCalls(page, "add_labels")).toHaveLength(1);
  expect((await invokeCalls(page, "search_prs")).length).toBe(before);
});
