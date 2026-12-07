import { expect, test } from "@playwright/test";
import { installBackendMock } from "./fixtures";

const fileConnection = {
  id: "file-local",
  name: "File PostgreSQL",
  host: "localhost",
  port: 5432,
  database: "postgres",
  username: "postgres",
  password: null,
  sslMode: "disable",
  readOnly: true,
  envTag: "local",
};

test("YAML connections load at startup, show their source, and connect", async ({ page }) => {
  await installBackendMock(page, { fileConnections: [fileConnection] });
  await page.goto("/");
  const item = page.getByRole("option", { name: /File PostgreSQL/ });
  await expect(item).toBeVisible();
  await expect(page.getByText("config.yml", { exact: true })).toBeVisible();
  await expect(page.getByText("Read-only", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByText("Keyboard-first PostgreSQL client")).toBeVisible();
});

test("session connections survive a config reload", async ({ page }) => {
  await installBackendMock(page, { fileConnections: [fileConnection] });
  await page.goto("/");
  await expect(page.getByRole("option", { name: /File PostgreSQL/ })).toBeVisible();
  await page.getByRole("button", { name: "New", exact: false }).click();
  await page.getByLabel("Connection name").fill("Session connection");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByText("Keyboard-first PostgreSQL client")).toBeVisible();
  await page.keyboard.press("Meta+N");
  await page.getByRole("button", { name: "Reload connection config" }).click();
  await expect(page.getByRole("option", { name: /File PostgreSQL/ })).toBeVisible();
  await expect(page.getByRole("option", { name: /Session connection/ })).toBeVisible();
});
