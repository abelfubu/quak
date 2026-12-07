import { expect, test } from "@playwright/test";
import { connectToFixtureDb, enterVimInsert, installBackendMock, openQueryTab } from "./fixtures";

test("86 x 80 result rendering and keyboard navigation stay responsive", async ({ page }) => {
  await installBackendMock(page);
  await connectToFixtureDb(page);
  await page.evaluate(() => {
    const internals = (window as any).__TAURI_INTERNALS__;
    const invoke = internals.invoke;
    internals.invoke = (command: string, args: Record<string, unknown>) => {
      if (command !== "run_query" || !String(args.sql).includes("wide_benchmark")) {
        return invoke(command, args);
      }
      const columns = Array.from({ length: 80 }, (_, index) => ({ name: `column_${index}`, dataType: "text" }));
      const rows = Array.from({ length: 86 }, (_, row) =>
        columns.map((_, column) => `value-${row}-${column}-with-a-representative-text-value`),
      );
      return Promise.resolve({ columns, rows, rowCount: rows.length, durationMs: 1, truncated: false });
    };
  });
  await openQueryTab(page);
  await enterVimInsert(page);
  await page.keyboard.type("SELECT wide_benchmark");

  const renderStart = Date.now();
  await page.keyboard.press("Meta+Enter");
  const grid = page.getByRole("grid");
  await expect(grid).toBeVisible();
  await expect(grid.locator(".data-grid-head-cell.data-grid-col-active").first()).toHaveCSS("box-shadow", "none");
  await expect(grid.locator("tbody td")).toHaveCount(86 * 81);
  const renderMs = Date.now() - renderStart;

  const navigationMs = await page.evaluate(() => {
    const grid = document.querySelector(".data-grid")!;
    const start = performance.now();
    for (let index = 0; index < 10; index++) {
      grid.dispatchEvent(new KeyboardEvent("keydown", { key: "j", bubbles: true }));
    }
    return performance.now() - start;
  });
  await expect(page.locator('[data-cell="10:0"]')).toHaveClass(/data-grid-cell-active/);
  console.log(`wide grid: render=${renderMs}ms, 10 navigations=${navigationMs.toFixed(1)}ms`);
  expect(renderMs).toBeLessThan(1000);
  expect(navigationMs).toBeLessThan(100);
});
