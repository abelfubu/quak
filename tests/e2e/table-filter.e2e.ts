import { expect, test } from "@playwright/test";
import { connectToFixtureDb, installBackendMock, invokeCalls, vimStatus } from "./fixtures";

test("table filter uses compact Monaco, Vim insert mode, and quoted column completions", async ({ page }) => {
  await installBackendMock(page);
  await connectToFixtureDb(page);
  await page.getByRole("treeitem", { name: /^orderItems/ }).dblclick();
  const grid = page.getByRole("grid");
  await expect(grid).toBeVisible();
  const selectedTable = page.getByRole("treeitem", { name: /^orderItems/ });
  await expect(selectedTable).toHaveCSS("padding-left", "4px");
  await expect(selectedTable).toHaveCSS("border-radius", "0px");
  const subtleColor = await page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.backgroundColor = "var(--surface-container-high)";
    document.body.append(probe);
    const color = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return color;
  });
  await expect.poll(() => selectedTable.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(subtleColor);
  await grid.focus();

  await page.keyboard.press("/");
  const filter = page.locator(".table-where-field");
  const input = filter.locator("textarea.inputarea");
  await expect(input).toBeFocused();
  await expect(vimStatus(page)).toHaveText("INSERT");
  await expect(filter.locator(".sql-editor-compact")).toBeVisible();
  const editorBox = await filter.locator(".monaco-editor").boundingBox();
  const cursorBox = await filter.locator(".cursor").first().boundingBox();
  expect(cursorBox!.x - editorBox!.x).toBeGreaterThanOrEqual(8);

  await page.keyboard.type(" ");
  await page.keyboard.press("Meta+K");
  const suggest = filter.locator(".suggest-widget.visible");
  await expect(suggest).toContainText("displayName");
  await page.keyboard.press("Enter");
  await expect(filter.locator(".view-lines")).toContainText('"displayName"');
  expect(await invokeCalls(page, "run_query")).toHaveLength(1);

  await page.keyboard.type(" = 'Ada'");
  await page.keyboard.press("Meta+Enter");
  await expect(grid).toBeFocused();
  await expect(vimStatus(page)).toHaveText("NORMAL");
  const runs = await invokeCalls(page, "run_query");
  expect(runs.at(-1)?.args.sql).toContain('WHERE "displayName" = \'Ada\'');

  await page.keyboard.press("/");
  await expect(vimStatus(page)).toHaveText("INSERT");
  await page.keyboard.press("Escape");
  await expect(vimStatus(page)).toHaveText("NORMAL");
  await expect(input).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(grid).toBeFocused();
});

test("sidebar filter keeps the schema and table list at a fixed vertical position", async ({ page }) => {
  const tables = [
    { schema: "public", name: "orderItems", kind: "table", columnCount: 2, rowEstimate: 1, totalBytes: 8192 },
    { schema: "public", name: "users", kind: "table", columnCount: 3, rowEstimate: 3, totalBytes: 8192 },
    ...Array.from({ length: 60 }, (_, index) => ({
      schema: "public", name: `table_${index}`, kind: "table", columnCount: 2, rowEstimate: 0, totalBytes: 8192,
    })),
  ];
  await installBackendMock(page, { tables });
  await connectToFixtureDb(page);
  const schema = page.locator(".sexplorer-schema");
  const filter = page.getByRole("textbox", { name: "Filter tables..." });
  const initialY = (await schema.boundingBox())!.y;

  await filter.fill("orderItems");
  await expect(page.getByRole("treeitem", { name: /^orderItems/ })).toBeVisible();
  expect((await schema.boundingBox())!.y).toBe(initialY);

  await filter.fill("");
  await expect(page.getByRole("treeitem", { name: /^users/ })).toBeVisible();
  expect((await schema.boundingBox())!.y).toBe(initialY);
});
