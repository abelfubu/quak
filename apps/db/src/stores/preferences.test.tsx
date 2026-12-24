// @vitest-environment jsdom
import { cleanup, render } from "@solidjs/testing-library";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ColorTheme } from "@quak/ui";
import { invoke } from "@tauri-apps/api/core";
import { PreferencesProvider, usePreferences, type Preferences } from "./preferences";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
const mockedInvoke = vi.mocked(invoke);

type SuiteSettings = {
  global: { theme: "system" | "light" | "dark"; colorTheme: ColorTheme; primaryColor: string | null; primaryColorLight?: string | null; primaryColorDark?: string | null; relativeLineNumbers: boolean; escapeClearsVisual: boolean; vimNavigation?: boolean };
  db: { rowLimit: number; vimNavigation: boolean };
};

const defaults = (): SuiteSettings => ({
  global: { theme: "system", colorTheme: "github", primaryColor: null, primaryColorLight: "#000000", primaryColorDark: "#ffffff", relativeLineNumbers: false, escapeClearsVisual: true },
  db: { rowLimit: 250, vimNavigation: true },
});
let settings: SuiteSettings;

async function createPrefs(): Promise<Preferences> {
  let prefs!: Preferences;
  render(() => <PreferencesProvider>{(() => { prefs = usePreferences(); return ""; })()}</PreferencesProvider>);
  await Promise.resolve();
  await Promise.resolve();
  return prefs;
}

beforeEach(() => {
  localStorage.clear();
  settings = defaults();
  delete document.documentElement.dataset.theme;
  mockedInvoke.mockImplementation(async (command, args) => {
    if (command === "load_suite_settings") return settings;
    if (command === "save_suite_settings") {
      settings = (args as { settings: SuiteSettings }).settings;
      return settings;
    }
    return null;
  });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  document.documentElement.style.removeProperty("--primary");
  document.documentElement.style.removeProperty("--on-primary");
  Reflect.deleteProperty(window, "matchMedia");
});

describe("YAML-backed preferences", () => {
  it("uses defaults and ignores legacy localStorage preferences", async () => {
    localStorage.setItem("quak-db.preferences.v1", JSON.stringify({ theme: "light", rowLimit: 1000 }));
    localStorage.setItem("quak-db.theme.v1", "light");
    const prefs = await createPrefs();
    expect(prefs.state.vimNavigation).toBe(true);
    expect(prefs.state.theme).toBe("system");
    expect(prefs.state.colorTheme).toBe("github");
    expect(prefs.state.rowLimit).toBe(250);
    expect(prefs.state.primaryColor).toBeNull();
    expect(prefs.state.primaryColorLight).toBe("#000000");
    expect(prefs.state.primaryColorDark).toBe("#ffffff");
  });

  it("migrates native null variants from the legacy shared accent", async () => {
 settings.global = { ...settings.global, primaryColor: "#3b82f6", primaryColorLight: null, primaryColorDark: null };
 const prefs = await createPrefs();
 expect(prefs.state.primaryColorLight).toBe("#3b82f6");
 expect(prefs.state.primaryColorDark).toBe("#3b82f6");
});

it("uses the normal default for one missing variant in a mixed config", async () => {
 settings.global = { ...settings.global, primaryColor: "#3b82f6", primaryColorLight: "#ff6600", primaryColorDark: null };
 const prefs = await createPrefs();
 expect(prefs.state.primaryColorLight).toBe("#ff6600");
 expect(prefs.state.primaryColorDark).toBe("#ffffff");
});

it("loads shared and database settings", async () => {
    settings = {
      global: { theme: "light", colorTheme: "catppuccin", primaryColor: "#3B82F6", relativeLineNumbers: true, escapeClearsVisual: false },
      db: { rowLimit: 1000, vimNavigation: false },
    };
    const prefs = await createPrefs();
    expect(prefs.state.theme).toBe("light");
    expect(prefs.state.colorTheme).toBe("catppuccin");
    expect(prefs.state.primaryColor).toBe("#3b82f6");
    expect(prefs.state.primaryColorLight).toBe("#3b82f6");
    expect(prefs.state.primaryColorDark).toBe("#3b82f6");
    expect(prefs.state.relativeRows).toBe(true);
    expect(prefs.state.escapeCancels).toBe(false);
    expect(prefs.state.rowLimit).toBe(1000);
    expect(prefs.state.vimNavigation).toBe(false);
  });

  it("sanitizes backend values field by field", async () => {
    settings = {
      global: { theme: "neon", primaryColor: "orange", relativeLineNumbers: true, escapeClearsVisual: false },
      db: { rowLimit: 999, vimNavigation: false },
    } as unknown as SuiteSettings;
    const prefs = await createPrefs();
    expect(prefs.state.theme).toBe("system");
    expect(prefs.state.primaryColor).toBeNull();
    expect(prefs.state.primaryColorLight).toBe("#000000");
    expect(prefs.state.primaryColorDark).toBe("#ffffff");
    expect(prefs.state.relativeRows).toBe(true);
    expect(prefs.state.escapeCancels).toBe(false);
    expect(prefs.state.rowLimit).toBe(250);
  });

  it("writes suite settings without localStorage preference writes", async () => {
    const prefs = await createPrefs();
    prefs.update({ relativeRows: true, rowLimit: 500, theme: "light", vimNavigation: false });
    await expect.poll(() => settings.global.relativeLineNumbers).toBe(true);
    await expect.poll(() => settings.global.theme).toBe("light");
    await expect.poll(() => settings.db.rowLimit).toBe(500);
    await expect.poll(() => settings.global.vimNavigation).toBe(false);
    await expect.poll(() => settings.db.vimNavigation).toBe(false);
    expect(localStorage.getItem("quak-db.preferences.v1")).toBeNull();
    expect(localStorage.getItem("quak-db.theme.v1")).toBeNull();
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("applies independent light and dark accents and resets their defaults", async () => {
    const prefs = await createPrefs();
    prefs.update({ theme: "light", primaryColorLight: "#3B82F6", primaryColorDark: "#FFFFFF" });
    await expect.poll(() => prefs.state.primaryColorLight).toBe("#3b82f6");
    expect(document.documentElement.style.getPropertyValue("--primary")).toBe("#3b82f6");
    prefs.update({ theme: "dark" });
    expect(document.documentElement.style.getPropertyValue("--primary")).toBe("#ffffff");
    prefs.reset();
    expect(prefs.state.primaryColorLight).toBe("#000000");
    expect(prefs.state.primaryColorDark).toBe("#ffffff");
  });

  it("System follows live OS changes and explicit themes stop following", async () => {
    let light = false;
    const listeners = new Set<() => void>();
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: () => ({
        matches: light,
        addEventListener: (_: string, listener: () => void) => listeners.add(listener),
        removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
      }),
    });
    const prefs = await createPrefs();
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.style.getPropertyValue("--primary")).toBe("#ffffff");
    light = true;
    listeners.forEach((listener) => listener());
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.style.getPropertyValue("--primary")).toBe("#000000");
    prefs.update({ theme: "dark" });
    light = false;
    listeners.forEach((listener) => listener());
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(listeners.size).toBe(0);
  });

  it("reset writes defaults to both suite files", async () => {
    const prefs = await createPrefs();
    prefs.update({ vimNavigation: false, theme: "light", rowLimit: 1000 });
    prefs.reset();
    expect(settings).toEqual(defaults());
    expect(prefs.state.theme).toBe("system");
    expect(prefs.state.rowLimit).toBe(250);
  });
});
