// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { applyAccentColor, applyAppearance, COLOR_THEMES, colorThemeLabel, isColorTheme, resolveAppearance } from "./appearance";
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

  it("applies and clears the shared accent", () => {
    applyAccentColor("#3b82f6");
    expect(document.documentElement.style.getPropertyValue("--primary")).toBe("#3b82f6");
    applyAccentColor(null);
    expect(document.documentElement.style.getPropertyValue("--primary")).toBe("");
  });
});
