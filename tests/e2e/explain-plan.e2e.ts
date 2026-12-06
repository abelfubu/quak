import { test, expect } from "@playwright/test";
import {
  connectToFixtureDb,
  enterVimInsert,
  installBackendMock,
  invokeCalls,
  openQueryTab,
} from "./fixtures";

test("Cmd+E runs EXPLAIN ANALYZE and exposes tree, JSON, and node inspector", async ({ page }) => {
  await installBackendMock(page);
  await connectToFixtureDb(page);
  await openQueryTab(page);
  await enterVimInsert(page);
  await page.keyboard.type("SELECT * FROM users WHERE active = true;");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Meta+E");

  await expect(page.getByText("Execution plan", { exact: true })).toBeVisible();
  await expect(page.locator(".query-plan-op-name").filter({ hasText: "Seq Scan" }).first()).toBeVisible();
  await expect(page.locator(".query-plan-relation").filter({ hasText: "on users" }).first()).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Inspector" })).toContainText("Node Inspector");
  const explainCalls = await invokeCalls(page, "explain");
  expect(explainCalls).toHaveLength(1);
  expect(explainCalls[0].args).toMatchObject({
    analyze: true,
    sql: "SELECT * FROM users WHERE active = true;",
  });

  await page.keyboard.press("2");
  await expect(page.locator("pre").filter({ hasText: '"Planning Time": 0.15' })).toBeVisible();
  await page.keyboard.press("1");
  await expect(page.getByRole("tab", { name: "Plan Tree" })).toHaveAttribute("aria-selected", "true");

  await page.getByRole("button", { name: /Re-run/ }).click();
  await expect.poll(async () => (await invokeCalls(page, "explain")).length).toBe(2);
});
