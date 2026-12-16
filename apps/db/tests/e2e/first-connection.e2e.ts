import { test, expect } from "@playwright/test";
import { installBackendMock, invokeCalls } from "./fixtures";

test("first connection focuses its table list; / focuses and applies the table filter", async ({ page }) => {
  await installBackendMock(page);
  await page.addInitScript(() => localStorage.clear());
  await page.goto("/");

  const logo = page.getByRole("img", { name: "quak db" });
  await expect(logo).toBeVisible();
  await expect(page.locator(".topbar-brand .quak-product-label")).toHaveText("db");
expect(await logo.evaluate((element) => element.getBoundingClientRect().height)).toBe(24);
  await expect(logo).toHaveAttribute("viewBox", "0 0 280 110.5");
  expect(await logo.locator(".quak-logo-dot").evaluate((dot) => getComputedStyle(dot).fill))
    .toBe(await page.locator("html").evaluate((root) => {
      const probe = document.createElement("span");
      probe.style.color = "var(--primary)";
      root.append(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    }));

  await page.getByLabel("Connection name").fill("First fixture DB");
  await page.getByRole("button", { name: /^Connect/ }).click();

  await expect(page.locator(".sexplorer")).toBeVisible();
  await expect(page.locator(".sexplorer")).toContainText("First fixture DB");
  const tree = page.getByRole("tree");
  await expect(tree.getByText("users", { exact: true })).toBeVisible();
  await expect(tree).toBeFocused();

  await page.keyboard.press("/");
  const filter = page.getByPlaceholder("Filter tables...");
  await expect(filter).toBeFocused();
  await page.keyboard.type("user");
  await expect(filter).toHaveValue("user");
  await expect(tree.getByText("users", { exact: true })).toBeVisible();
  await expect(tree.getByText("orders", { exact: true })).toHaveCount(0);
});

test("connection ports cross IPC as validated numbers", async ({ page }) => {
  await installBackendMock(page);
  await page.addInitScript(() => localStorage.clear());
  await page.goto("/");

  await page.getByLabel("Connection name").fill("Port fixture");
  await page.getByLabel("Port", { exact: true }).fill("1111");
  await page.getByRole("button", { name: /^Test connection/ }).click();

  await expect(page.locator(".cm-ping")).toHaveText("Connected in 1.5 ms");
  const call = (await invokeCalls(page)).find((entry) => entry.cmd === "test_connection");
  expect(call).toBeDefined();
  const config = (call!.args as { config: { port: unknown } }).config;
  expect(config.port).toBe(1111);
  expect(typeof config.port).toBe("number");
});
