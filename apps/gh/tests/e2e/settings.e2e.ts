import { test, expect, invokeCalls } from "./fixtures";

test("settings persist shared appearance and GitHub theme through global.yml commands", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Settings" });
  await expect(page.getByTestId("quak-build-info")).toContainText("Build ");
  await expect(page.getByTestId("quak-build-info")).toContainText("development");
  await expect(dialog.getByRole("button", { name: "System", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByRole("combobox", { name: "Theme" })).toContainText("GitHub");
  await expect(dialog.getByLabel("Light accent color", { exact: true })).toHaveValue("#000000");
  await expect(dialog.getByLabel("Dark accent color", { exact: true })).toHaveValue("#ffffff");
  await expect(page.locator("html")).toHaveAttribute("data-color-theme", "github");

  await dialog.getByLabel("Light accent color", { exact: true }).evaluate((input: HTMLInputElement) => {
    input.value = "#3b82f6";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await dialog.getByLabel("Dark accent color", { exact: true }).evaluate((input: HTMLInputElement) => {
    input.value = "#f8fafc";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect.poll(async () => (await invokeCalls(page, "save_appearance_settings")).length).toBeGreaterThan(0);
  expect((await invokeCalls(page, "save_appearance_settings")).at(-1)?.args).toMatchObject({
    settings: { primaryColorLight: "#3b82f6", primaryColorDark: "#f8fafc" },
  });

  await dialog.getByRole("button", { name: "Light", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue("--primary"))).toBe("#3b82f6");
  await expect.poll(async () => (await invokeCalls(page, "save_appearance_settings")).length).toBeGreaterThan(0);
  const saves = await invokeCalls(page, "save_appearance_settings");
  expect(saves.at(-1)?.args).toMatchObject({ settings: { theme: "light", colorTheme: "github" } });

  await dialog.getByRole("button", { name: "Dark", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue("--primary"))).toBe("#f8fafc");
  await dialog.getByRole("button", { name: "System", exact: true }).click();
  const system = await page.evaluate(() => window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", system);

  await dialog.getByRole("combobox", { name: "Theme" }).click();
  await expect(page.locator(".select-content [role=option]")).toHaveText(["GitHub", "Tokyo Night", "Catppuccin", "Gruvbox"]);
  await page.getByRole("option", { name: "Tokyo Night" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-color-theme", "tokyo-night");
  await expect.poll(async () => (await invokeCalls(page, "save_appearance_settings")).at(-1)?.args).toMatchObject({ settings: { colorTheme: "tokyo-night" } });

  await page.evaluate(() => {
    (window as any).__GH_REMOTE_APPEARANCE__ = { theme: "dark", colorTheme: "gruvbox" };
    window.dispatchEvent(new Event("focus"));
  });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("html")).toHaveAttribute("data-color-theme", "gruvbox");
  await expect(dialog.getByRole("button", { name: "Dark", exact: true })).toHaveAttribute("aria-pressed", "true");
});
