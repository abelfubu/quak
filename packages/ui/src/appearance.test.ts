// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { applyAccentColor, applyAppearance, resolveAppearance } from "./appearance";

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

  it("applies and clears the shared accent", () => {
    applyAccentColor("#3b82f6");
    expect(document.documentElement.style.getPropertyValue("--primary")).toBe("#3b82f6");
    applyAccentColor(null);
    expect(document.documentElement.style.getPropertyValue("--primary")).toBe("");
  });
});
