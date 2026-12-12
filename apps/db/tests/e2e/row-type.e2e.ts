import { expect, test } from "@playwright/test";
import { connectToFixtureDb, installBackendMock, openQueryTab, runSql } from "./fixtures";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

test.beforeEach(async ({ page }) => {
  await installBackendMock(page);
  await page.goto("/");
  await connectToFixtureDb(page);
});

async function chooseLanguage(page: import("@playwright/test").Page, name: string) {
  const dialog = page.getByRole("dialog", { name: "Copy row as type" });
  await dialog.getByRole("combobox", { name: "Language" }).click();
  await page.getByRole("option", { name, exact: true }).click();
}

test("yt infers a Rust type from the active table row and copies it", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("treeitem", { name: /^users/ }).dblclick();
  const grid = page.locator(".data-grid");
  await expect(grid.locator("tbody tr").first()).toBeVisible();
  await grid.locator("tbody .data-grid-cell").first().click();
  await grid.focus();
  await expect(grid).toBeFocused();
  await page.keyboard.press("y");
  await page.keyboard.press("t");

  const dialog = page.getByRole("dialog", { name: "Copy row as type" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "Type name" })).toHaveValue("UsersRow");
  const language = dialog.getByRole("combobox", { name: "Language" });
  await expect(language).toBeFocused();
  await expect(language).toHaveCSS("outline-width", "1px");
  await expect.poll(async () => Math.round((await dialog.boundingBox())!.width)).toBe(440);
  const popupWidth = (await dialog.boundingBox())!.width;
  const inputBox = dialog.locator(".field-box");
  expect(await language.evaluate((element) => element.getBoundingClientRect().height)).toBe(34);
  expect(await inputBox.evaluate((element) => element.getBoundingClientRect().height)).toBe(34);
  expect(await language.evaluate((element) => getComputedStyle(element).backgroundColor))
    .toBe(await inputBox.evaluate((element) => getComputedStyle(element).backgroundColor));
  await language.hover();
  expect(await language.evaluate((element) => getComputedStyle(element).backgroundColor))
    .toBe(await inputBox.evaluate((element) => getComputedStyle(element).backgroundColor));
  await page.mouse.move(0, 0);
  const triggerBox = (await language.boundingBox())!;
  const chevronBox = (await language.locator(".select-icon svg").boundingBox())!;
  expect(Math.abs((triggerBox.y + triggerBox.height / 2) - (chevronBox.y + chevronBox.height / 2))).toBeLessThanOrEqual(1);
  const languageGap = await dialog.getByText("Language", { exact: true }).evaluate((label) => {
    const control = document.querySelector(".row-type-form .select-trigger")!;
    return control.getBoundingClientRect().top - label.getBoundingClientRect().bottom;
  });
  const inputGap = await dialog.getByText("Type name", { exact: true }).evaluate((label) => {
    const control = document.querySelector(".row-type-form .field-box")!;
    return control.getBoundingClientRect().top - label.getBoundingClientRect().bottom;
  });
  expect(languageGap).toBe(inputGap);
  await language.click();
  await expect(page.getByRole("option", { name: "TypeScript", exact: true })).toBeFocused();
  await expect(page.getByRole("option")).toHaveCount(10);
  expect((await dialog.boundingBox())!.width).toBe(popupWidth);
  await expect(page.getByRole("option", { name: "Zod schema" })).toBeVisible();
  await page.getByRole("option", { name: "Elixir" }).focus();
  const activeOption = page.locator(".select-option[data-highlighted]");
  await expect(activeOption).toHaveText("Elixir");
  await expect(activeOption).toBeFocused();
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await page.keyboard.press("ArrowUp");
  await expect(activeOption).toBeFocused();
  await expect(activeOption).toHaveText("Zod schema");
  expect(await activeOption.evaluate((option) => {
    const optionRect = option.getBoundingClientRect();
    const listRect = option.parentElement!.getBoundingClientRect();
    return optionRect.top >= listRect.top
      && optionRect.bottom <= listRect.bottom + 1;
  })).toBe(true);
  expect(await page.getByRole("listbox").evaluate((list) => list.scrollTop)).toBeLessThanOrEqual(4);
  await page.keyboard.press("Escape");
  await expect(dialog.getByRole("listbox")).toHaveCount(0);
  await expect(language).toBeFocused();
  await chooseLanguage(page, "Rust");
  await expect(dialog.getByRole("textbox", { name: "Type name" })).toHaveValue("UsersRow");
  await expect(dialog.getByRole("button", { name: /Copy type/ })).toBeEnabled();
  await dialog.getByRole("button", { name: /Copy type/ }).click();

  await expect(dialog).toHaveCount(0);
  const successToast = page.getByRole("status").filter({ hasText: "Type copied successfully: UsersRow (Rust)" });
  await expect(successToast).toBeVisible();
  await expect(successToast).toHaveCSS("background-color", "rgb(218, 251, 225)");
  await expect(successToast.locator(".toast-message")).toHaveCSS("color", "rgb(24, 28, 34)");
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  expect(clipboard).toContain("pub struct UsersRow");
  expect(clipboard).toContain("pub name");
  await expect(grid).toBeFocused();
});

test("yt also works in read-only SQL query results", async ({ page }) => {
  await openQueryTab(page);
  await runSql(page, "SELECT * FROM users;");
  await page.keyboard.up("Meta");
  const grid = page.locator(".query-results .data-grid");
  await expect(grid).toBeFocused();
  await page.keyboard.press("y");
  await page.keyboard.press("t");

  const dialog = page.getByRole("dialog", { name: "Copy row as type" });
  await expect(dialog.getByRole("textbox", { name: "Type name" })).toHaveValue("QueryRow");
  await chooseLanguage(page, "TypeScript");
  await expect(dialog.getByRole("button", { name: /Copy type/ })).toBeEnabled();
  await page.keyboard.press("y");

  await expect(dialog).toHaveCount(0);
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  expect(clipboard).toContain("export interface QueryRow");
  expect(clipboard).toContain("name:");
  expect(clipboard).not.toContain("class Convert");
});

test("type popup supports Zod, Enter, Escape, and x", async ({ page }) => {
  await openQueryTab(page);
  await runSql(page, "SELECT * FROM users;");
  await page.keyboard.up("Meta");
  const grid = page.locator(".query-results .data-grid");
  const openPopup = async () => {
    await expect(grid).toBeFocused();
    await page.keyboard.press("y");
    await page.keyboard.press("t");
    return page.getByRole("dialog", { name: "Copy row as type" });
  };

  let dialog = await openPopup();
  await expect(dialog.getByRole("combobox", { name: "Language" })).toBeFocused();
  const activeCell = page.locator(".query-results .data-grid-cell-active");
  const activeBefore = await activeCell.getAttribute("data-cell-id");
  await page.keyboard.press("j");
  await page.keyboard.press("k");
  expect(await activeCell.getAttribute("data-cell-id")).toBe(activeBefore);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(grid).toBeFocused();

  dialog = await openPopup();
  await page.keyboard.press("x");
  await expect(dialog).toHaveCount(0);

  dialog = await openPopup();
  await chooseLanguage(page, "TypeScript");
  const language = dialog.getByRole("combobox", { name: "Language" });
  await expect(language).toContainText("TypeScript");
  await language.click();
  const zodOption = page.getByRole("option", { name: "Zod schema" });
  await zodOption.focus();
  await expect(zodOption).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(language).toContainText("Zod schema");
  const typeName = dialog.getByRole("textbox", { name: "Type name" });
  await typeName.fill("MyCustomType");
  await expect(typeName).toHaveValue("MyCustomType");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(typeName).toHaveValue("MyCustomType");
  await expect(typeName).not.toBeFocused();
  await expect(dialog.getByRole("combobox", { name: "Language" })).toBeFocused();
  await expect(dialog.getByRole("button", { name: /Copy type/ })).toBeEnabled();
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Type copied successfully" })).toBeVisible();
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  expect(clipboard).toContain('import { z } from "zod"');
  expect(clipboard).toContain("MyCustomTypeSchema");
  expect(clipboard).toContain("z.object");

  dialog = await openPopup();
  await expect(dialog.getByRole("button", { name: /Copy type/ })).toBeEnabled();
  await expect(dialog.getByText("Copying…")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});
