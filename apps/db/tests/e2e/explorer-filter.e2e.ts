import { expect, test } from "@playwright/test";
import { connectToFixtureDb, installBackendMock } from "./fixtures";

test("arrow keys choose the third filtered table and Enter opens it", async ({ page }) => {
  await installBackendMock(page);
  await page.addInitScript(() => {
    const internals = (window as any).__TAURI_INTERNALS__;
    const invoke = internals.invoke;
    internals.invoke = (command: string, args: Record<string, unknown>) => {
      if (command === "list_tables") {
        return Promise.resolve([
          { name: "accounts", kind: "table", schema: "public", columnCount: 2, rowEstimate: 4, totalBytes: 8192 },
          { name: "business_orders", kind: "table", schema: "public", columnCount: 5, rowEstimate: 20, totalBytes: 8192 },
          { name: "business_partners", kind: "table", schema: "public", columnCount: 3, rowEstimate: 8, totalBytes: 8192 },
          { name: "small_business_invoices", kind: "table", schema: "public", columnCount: 6, rowEstimate: 30, totalBytes: 8192 },
          { name: "users", kind: "table", schema: "public", columnCount: 3, rowEstimate: 2, totalBytes: 8192 },
        ]);
      }
      return invoke(command, args);
    };
  });
  await connectToFixtureDb(page);
  const filter = page.getByPlaceholder("Filter tables...");
  await filter.fill("business");
  await expect(page.getByRole("treeitem")).toHaveCount(3);

  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("treeitem", { name: /business_orders/ })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("treeitem", { name: /small_business_invoices/ })).toHaveAttribute("aria-selected", "true");
  await expect(filter).toBeFocused();
  await expect(filter).toHaveValue("business");

  await page.keyboard.type("_invoices");
  await expect(filter).toHaveValue("business_invoices");
  await expect(page.getByRole("treeitem")).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("tab", { name: "public.small_business_invoices" })).toBeVisible();
  await expect(page.getByRole("grid")).toBeVisible();
});
