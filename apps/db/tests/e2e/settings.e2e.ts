import { expect, test } from "@playwright/test";
import { connectToFixtureDb, installBackendMock, invokeCalls, monacoInput, openQueryTab, readBackendState } from "./fixtures";

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
});

const setRowLimit = async (dialog: import("@playwright/test").Locator, value: number) => {
  await dialog.getByRole("combobox", { name: "Default row limit" }).click();
  await dialog.page().getByRole("option", { name: `${value} rows` }).click();
};

const openSettings = async (page: import("@playwright/test").Page) => {
  await page.keyboard.press("Meta+,");
  return page.getByRole("dialog", { name: "Settings" });
};

test("System is the default theme and follows live OS appearance changes", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await installBackendMock(page);
  await connectToFixtureDb(page);
  await openSettings(page);
  const dialog = page.getByRole("dialog", { name: "Settings" });
  await dialog.getByRole("tab", { name: /Themes/ }).click();
  const system = dialog.getByRole("button", { name: /^System/ });
  await expect(system).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await dialog.getByRole("button", { name: /^Dark/ }).click();
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await system.click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await openSettings(page);
  await page.getByRole("dialog", { name: "Settings" }).getByRole("tab", { name: /Themes/ }).click();
  await expect(page.getByRole("button", { name: /^System/ })).toHaveAttribute("aria-pressed", "true");
});

test("1/2/3 switch settings categories from the filter and / restores filter focus", async ({ page }) => {
  await installBackendMock(page);
  await connectToFixtureDb(page);
  await openSettings(page);
  const dialog = page.getByRole("dialog", { name: "Settings" });
  const filter = dialog.getByRole("textbox", { name: "Filter settings" });
  await expect(filter).toBeFocused();

  await page.keyboard.press("2");
  await expect(dialog.getByRole("heading", { name: "Appearance & Themes", exact: true })).toBeVisible();
  await page.keyboard.press("3");
  await expect(dialog.getByRole("heading", { name: "Query & Grid", exact: true })).toBeVisible();
  await page.keyboard.press("1");
  await expect(dialog.getByRole("heading", { name: "Vim Keybinds", exact: true })).toBeVisible();
  await expect(filter).toHaveValue("");

  await dialog.getByRole("tab", { name: /Appearance & Themes/ }).click();
  await page.keyboard.press("/");
  await expect(filter).toBeFocused();
  await page.keyboard.type("vim");
  await expect(filter).toHaveValue("vim");
});

test("Cmd+, opens settings from Monaco and Escape restores editor focus", async ({ page }) => {
  await installBackendMock(page);
  await connectToFixtureDb(page);
  await openQueryTab(page);
  await page.keyboard.press("Meta+Comma");
  await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
  await page.keyboard.press("Escape"); // leave the focused filter
  await page.keyboard.press("Escape"); // close the modal
  await expect(page.getByRole("dialog", { name: "Settings" })).toHaveCount(0);
  await expect(monacoInput(page)).toBeFocused();
});

test("light and dark accents apply immediately, persist, and reset to black and white", async ({ page }) => {
  await installBackendMock(page);
  await connectToFixtureDb(page);
  await openSettings(page);
  const dialog = page.getByRole("dialog", { name: "Settings" });
  await dialog.getByRole("tab", { name: /Themes/ }).click();
  await dialog.getByRole("button", { name: /^Light/ }).click();
  const light = dialog.getByLabel("Light accent color", { exact: true });
  const dark = dialog.getByLabel("Dark accent color", { exact: true });
  await light.evaluate((input: HTMLInputElement) => {
    input.value = "#3b82f6";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await dark.evaluate((input: HTMLInputElement) => {
    input.value = "#f8fafc";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue("--primary"))).toBe("#3b82f6");
  await dialog.getByRole("button", { name: /^Dark/ }).click();
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue("--primary"))).toBe("#f8fafc");
  await expect.poll(async () => (await readBackendState(page)).settings.global.primaryColorLight).toBe("#3b82f6");
  await expect.poll(async () => (await readBackendState(page)).settings.global.primaryColorDark).toBe("#f8fafc");

  await dialog.getByRole("button", { name: /^Save/ }).click();
  await expect(dialog).toHaveCount(0);
  await openSettings(page);
  await expect(page.getByLabel("Light accent color", { exact: true })).toHaveValue("#3b82f6");
  await expect(page.getByLabel("Dark accent color", { exact: true })).toHaveValue("#f8fafc");
  await page.getByRole("dialog", { name: "Settings" }).getByRole("button", { name: /Reset defaults/ }).click();
  await expect.poll(async () => (await readBackendState(page)).settings.global.primaryColorLight).toBe("#000000");
  await expect.poll(async () => (await readBackendState(page)).settings.global.primaryColorDark).toBe("#ffffff");
  await expect.poll(async () => (await readBackendState(page)).settings.global.primaryColor).toBeNull();
});

test("settings persist appearance, grid options, and reset defaults", async ({ page }) => {
  await installBackendMock(page);
  await page.goto("/");
  await expect(page.getByLabel("Connection name")).toBeVisible();
  const dialog = await openSettings(page);
  await expect(dialog).toBeVisible();

  await dialog.getByRole("tab", { name: /Appearance & Themes/ }).click();
  await expect(dialog.getByRole("combobox", { name: "Theme" })).toContainText("GitHub");
  await dialog.getByRole("button", { name: /^Light/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await dialog.getByLabel("Light accent color", { exact: true }).evaluate((input: HTMLInputElement) => {
    input.value = "#3b82f6";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

  await dialog.getByRole("tab", { name: /Query & Grid/ }).click();
  await setRowLimit(dialog, 500);
  await dialog.getByRole("button", { name: /^Save/ }).click();
  await expect(dialog).toHaveCount(0);

  const stored = await readBackendState(page);
  expect(stored.settings.global.theme).toBe("light");
  expect(stored.settings.db.rowLimit).toBe(500);
  expect(stored.settings.global.primaryColorLight).toBe("#3b82f6");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue("--primary"))).toBe("#3b82f6");
  await expect.poll(async () => (await readBackendState(page)).settings.global.primaryColorLight).toBe("#3b82f6");

  const reopened = await openSettings(page);
  await reopened.getByRole("tab", { name: /Query & Grid/ }).click();
  await expect(reopened.getByRole("combobox", { name: "Default row limit" })).toContainText("500 rows");
  await reopened.getByRole("button", { name: /Reset defaults/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(reopened.getByRole("combobox", { name: "Default row limit" })).toContainText("250 rows");
});

test("Vim navigation and row limits apply to real grids", async ({ page }) => {
  await installBackendMock(page);
  await connectToFixtureDb(page);
  await page.getByRole("treeitem", { name: /^users/ }).dblclick();
  const grid = page.getByRole("grid");
  await expect(grid).toBeVisible();
  await grid.focus();

  const dialog = await openSettings(page);
  await dialog.getByRole("switch", { name: "Modal Vim navigation" }).click();
  await expect(dialog.getByRole("switch", { name: "Modal Vim navigation" })).toHaveAttribute("aria-checked", "false");
  await dialog.getByRole("switch", { name: "Relative row numbers" }).click();
  await dialog.getByRole("button", { name: /^Save/ }).click();
  await expect(grid).toBeFocused();
  await page.keyboard.press("j");
  await expect(grid.locator("tbody tr").first()).toHaveAttribute("aria-selected", "true");
  await expect(grid.locator(".data-grid-row-number").nth(1)).toHaveText("1");

  const reopened = await openSettings(page);
  await reopened.getByRole("switch", { name: "Modal Vim navigation" }).click();
  await expect(reopened.getByRole("switch", { name: "Modal Vim navigation" })).toHaveAttribute("aria-checked", "true");
  await reopened.getByRole("tab", { name: /Query & Grid/ }).click();
  await setRowLimit(reopened, 500);
  await reopened.getByRole("button", { name: /^Save/ }).click();
  await page.keyboard.press("j");
  await expect(grid.locator("tbody tr").nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("r");
  const calls = await invokeCalls(page, "run_query");
  const limits = calls.map((call) => call.args.limit);
  expect(limits).toContain(500);
});

test("a remapped grid motion replaces the old binding", async ({ page }) => {
  await installBackendMock(page);
  await connectToFixtureDb(page);
  await page.getByRole("treeitem", { name: /^users/ }).dblclick();
  const grid = page.getByRole("grid");
  await expect(grid).toBeVisible();
  await grid.focus();

  const dialog = await openSettings(page);
  await dialog.getByRole("button", { name: "Remap keybind for Next row", exact: true }).click();
  const recorder = dialog.getByRole("textbox", { name: "Keybind for Next row" });
  await recorder.press("x");
  await recorder.press("Enter");
  await dialog.getByRole("button", { name: /^Save/ }).click();

  await expect(grid).toBeFocused();
  await page.keyboard.press("j");
  await expect(grid.locator("tbody tr").first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("x");
  await expect(grid.locator("tbody tr").nth(1)).toHaveAttribute("aria-selected", "true");
});
