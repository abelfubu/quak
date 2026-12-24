// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { accentColorsFor, applyAccentColor, applyAppearance, COLOR_THEMES, colorThemeLabel, DEFAULT_ACCENT_COLORS, isColorTheme, resolveAppearance, withAppearanceDefaults } from "./appearance";
import { shikiThemeName } from "./shiki";

afterEach(() => {
  Reflect.deleteProperty(window, "matchMedia");
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.colorTheme;
  document.documentElement.removeAttribute("style");
});

describe("suite appearance", () => {
  it("uses GitHub variants and follows system only in System mode", () => {
    let light = false;
    let listener: (() => void) | undefined;
    window.matchMedia = ((query: string) => ({
      media: query,
      get matches() { return light; },
      addEventListener: (_: string, callback: () => void) => { listener = callback; },
      removeEventListener: (_: string, callback: () => void) => { if (listener === callback) listener = undefined; },
    })) as unknown as typeof window.matchMedia;

    applyAppearance({ appearance: "system", theme: "github" });
    expect(document.documentElement.dataset.colorTheme).toBe("github");
    expect(document.documentElement.dataset.theme).toBe("dark");
    light = true;
    listener?.();
    expect(document.documentElement.dataset.theme).toBe("light");

    applyAppearance({ appearance: "dark", theme: "github" });
    listener?.();
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(resolveAppearance("system")).toBe("light");
  });

  it("registers dark and light variants for every theme family", () => {
    expect(COLOR_THEMES.map((theme) => theme.id)).toEqual(["github", "tokyo-night", "catppuccin", "gruvbox"]);
    for (const theme of COLOR_THEMES) {
      expect(isColorTheme(theme.id)).toBe(true);
      expect(colorThemeLabel(theme.id, "dark")).toBe(theme.dark);
      expect(colorThemeLabel(theme.id, "light")).toBe(theme.light);
      expect(shikiThemeName("dark", theme.id)).not.toBe(shikiThemeName("light", theme.id));
    }
    expect(isColorTheme("unknown")).toBe(false);
  });

  it("applies dedicated light and dark accents and migrates the legacy shared value", () => {
    applyAccentColor({ light: "#000000", dark: "#ffffff" });
    applyAppearance({ appearance: "dark", theme: "github" });
    expect(document.documentElement.style.getPropertyValue("--primary")).toBe("#ffffff");
    expect(document.documentElement.style.getPropertyValue("--on-primary")).toBe("#000000");
    applyAppearance({ appearance: "light", theme: "github" });
    expect(document.documentElement.style.getPropertyValue("--primary")).toBe("#000000");
    expect(document.documentElement.style.getPropertyValue("--on-primary")).toBe("#ffffff");
    expect(accentColorsFor({ primaryColor: "#3b82f6" })).toEqual({ light: "#3b82f6", dark: "#3b82f6" });
    expect(accentColorsFor({ primaryColor: null })).toEqual(DEFAULT_ACCENT_COLORS);
    expect(accentColorsFor({ primaryColor: "#3b82f6", primaryColorLight: null, primaryColorDark: null }))
      .toEqual({ light: "#3b82f6", dark: "#3b82f6" });
    expect(accentColorsFor({ primaryColor: "#3b82f6", primaryColorLight: "#ff6600", primaryColorDark: null }))
      .toEqual({ light: "#ff6600", dark: DEFAULT_ACCENT_COLORS.dark });
    const legacy = withAppearanceDefaults(
      { theme: "system", colorTheme: "github", primaryColor: null as string | null, primaryColorLight: "#000000", primaryColorDark: "#ffffff" },
      { theme: "dark", primaryColor: "#3b82f6" },
    );
    expect(accentColorsFor(legacy)).toEqual({ light: "#3b82f6", dark: "#3b82f6" });
  });
});
