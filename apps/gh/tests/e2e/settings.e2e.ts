import { test, expect, invokeCalls } from "./fixtures";

test("settings persist shared appearance and GitHub theme through global.yml commands", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Settings" });
  await expect(dialog.getByRole("button", { name: "System", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByRole("combobox", { name: "Theme" })).toContainText("GitHub");
  await expect(dialog.getByLabel("Accent color", { exact: true })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-color-theme", "github");

  await dialog.getByLabel("Accent color", { exact: true }).evaluate((input: HTMLInputElement) => {
    input.value = "#3b82f6";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect.poll(async () => (await invokeCalls(page, "save_appearance_settings")).length).toBeGreaterThan(0);
  expect((await invokeCalls(page, "save_appearance_settings")).at(-1)?.args).toMatchObject({
    settings: { primaryColor: "#3b82f6" },
  });

  await dialog.getByRole("button", { name: "Light", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect.poll(async () => (await invokeCalls(page, "save_appearance_settings")).length).toBeGreaterThan(0);
  const saves = await invokeCalls(page, "save_appearance_settings");
  expect(saves.at(-1)?.args).toMatchObject({ settings: { theme: "light", colorTheme: "github" } });

  await dialog.getByRole("button", { name: "Dark", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await dialog.getByRole("button", { name: "System", exact: true }).click();
  const system = await page.evaluate(() => window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", system);

  await page.evaluate(() => {
    (window as any).__GH_REMOTE_APPEARANCE__ = { theme: "dark", colorTheme: "github" };
    window.dispatchEvent(new Event("focus"));
  });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(dialog.getByRole("button", { name: "Dark", exact: true })).toHaveAttribute("aria-pressed", "true");
});
