import { test, expect } from "@playwright/test";
import { connectToFixtureDb, installBackendMock } from "./fixtures";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

const columnHeader = (page: import("@playwright/test").Page) =>
  page.getByRole("columnheader", { name: "Column", exact: true });

test("schema sections, column inspector, DDL, and tab navigation work together", async ({ page }) => {
  await installBackendMock(page);
  await connectToFixtureDb(page);
  await page.getByRole("treeitem", { name: /^users/ }).dblclick();
  const grid = page.getByRole("grid");
  await expect(grid).toBeVisible();
  await grid.focus();
  await page.keyboard.press("s");

  const schema = page.getByRole("region", { name: "public.users schema" });
  await expect(schema).toBeVisible();
  await expect(page.getByRole("tab", { name: "public.users • schema" })).toHaveAttribute("aria-selected", "true");
  await expect(columnHeader(page)).toBeVisible();
  await expect(schema.getByText("integer", { exact: true })).toBeVisible();
  await expect(page.getByText("Column • id", { exact: true })).toBeVisible();

  await page.keyboard.press("j");
  await expect(page.getByText("Column • name", { exact: true })).toBeVisible();
  await page.keyboard.press("k");
  await expect(page.getByText("Column • id", { exact: true })).toBeVisible();

  await page.keyboard.press("2");
  await expect(schema.getByText("users_pkey", { exact: true }).first()).toBeVisible();
  await expect(schema.getByText("(id)", { exact: true })).toBeVisible();
  await page.keyboard.press("3");
  await expect(schema.getByText("PRIMARY KEY (id)", { exact: true })).toBeVisible();
  await page.keyboard.press("4");
  await expect(schema.locator("pre.schema-ddl")).toContainText("CREATE TABLE public.users");
  await schema.focus();
  await page.keyboard.press("y");
  await page.keyboard.press("d");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("CREATE TABLE public.users");
  await page.keyboard.press("1");
  await expect(columnHeader(page)).toBeVisible();

  await page.keyboard.press("Shift+H");
  await expect(page.getByRole("tab", { name: /^public\.users/ }).first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Shift+L");
  await expect(page.getByRole("tab", { name: "public.users • schema" })).toHaveAttribute("aria-selected", "true");
  await expect(columnHeader(page)).toBeVisible();

  await expect(page.locator(".inspector").locator("..")).not.toHaveCSS("flex", "0 0 0px");
  await page.getByRole("tab", { name: /^Columns/ }).focus();
  await page.keyboard.press("Meta+I");
  await expect(page.locator(".inspector").locator("..")).toHaveCSS("flex", "0 0 0px");
  await page.keyboard.press("Meta+I");
  await expect(page.locator(".inspector").locator("..")).not.toHaveCSS("flex", "0 0 0px");

  await page.keyboard.press("Meta+W");
  await expect(page.getByRole("tab", { name: "public.users • schema" })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: /^public\.users/ }).first()).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".inspector").locator("..")).toHaveCSS("flex", "0 0 0px");

  await page.getByRole("grid").focus();
  await page.keyboard.press("s");
  await expect(page.getByRole("tab", { name: "public.users • schema" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".inspector").locator("..")).not.toHaveCSS("flex", "0 0 0px");
});

test("table DDL and Info inspectors use backend metadata", async ({ page }) => {
  await installBackendMock(page);
  await connectToFixtureDb(page);
  await page.getByRole("treeitem", { name: /^users/ }).dblclick();
  const grid = page.getByRole("grid");
  await expect(grid).toBeVisible();
  await grid.focus();
  await page.keyboard.press("Shift+D");
  await expect(page.locator(".inspector-ddl")).toContainText("CREATE TABLE public.users");
  await page.getByRole("tab", { name: "Info" }).click();
  await expect(page.locator(".table-info-list")).toContainText("public.users");
  await expect(page.locator(".table-info-list")).toContainText("8.0 KB");
  await expect(page.locator(".table-info-list")).toContainText("3", { exact: true });
});
