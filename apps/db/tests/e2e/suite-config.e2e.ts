import { expect, test } from "@playwright/test";
import { installBackendMock, invokeCalls } from "./fixtures";

test("suite YAML is the only persisted connection and preference source", async ({ page }) => {
  await installBackendMock(page, {
    fileConnections: [{
      id: "yaml", engine: "postgres", name: "YAML connection", host: "yaml-host", port: 5432,
      database: "postgres", username: "postgres", password: "yaml-secret", sslMode: "disable", readOnly: false,
    }],
  });
  await page.addInitScript(() => {
    localStorage.setItem("quak-db.custom-connections.v1", JSON.stringify([{
      id: "legacy-ui", engine: "postgres", name: "Must not load", host: "legacy", port: 5432,
      database: "postgres", username: "postgres", password: "old", sslMode: "disable", readOnly: false,
    }]));
    localStorage.setItem("quak-db.preferences.v1", JSON.stringify({ theme: "light", rowLimit: 1000 }));
    localStorage.setItem("quak-db.theme.v1", "light");
  });
  await page.goto("/");

  await expect(page.getByRole("option", { name: /YAML connection/ })).toBeVisible();
  await expect(page.getByText("Must not load", { exact: true })).toHaveCount(0);
  expect(await invokeCalls(page, "migrate_legacy_state")).toHaveLength(0);

  await page.getByRole("button", { name: /^New/ }).click();
  await page.getByLabel("Connection name").fill("Written connection");
  await page.getByLabel("Password", { exact: true }).fill("new-secret");
  await page.getByRole("button", { name: /^Connect/ }).click();
  const writes = await invokeCalls(page, "save_connection");
  expect(writes.at(-1)).toMatchObject({ args: { config: { name: "Written connection", password: "new-secret" } } });

  await page.keyboard.press("Meta+,");
  const settings = page.getByRole("dialog", { name: "Settings" });
  await settings.getByRole("tab", { name: /Appearance & Themes/ }).click();
  await settings.getByRole("button", { name: /^GitHub Dark/ }).click();
  await settings.getByRole("button", { name: /^Save/ }).click();

  await page.reload();
  await expect(page.getByRole("option", { name: /YAML connection/ })).toBeVisible();
  await expect(page.getByRole("option", { name: /Written connection/ })).toBeVisible();
  await expect(page.getByText("Must not load", { exact: true })).toHaveCount(0);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await invokeCalls(page, "migrate_legacy_state")).toHaveLength(0);
});
