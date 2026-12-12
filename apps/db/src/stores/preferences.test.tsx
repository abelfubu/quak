// @vitest-environment jsdom
import { cleanup, render } from "@solidjs/testing-library";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  PREFERENCES_STORAGE_KEY,
  PreferencesProvider,
  usePreferences,
  type Preferences,
} from "./preferences";

/** applyTheme persists here too (src/lib/theme.ts). */
const THEME_STORAGE_KEY = "quak-db.theme.v1";

function createPrefs(): Preferences {
  let prefs!: Preferences;
  function Fixture() {
    prefs = usePreferences();
    return null;
  }
  render(() => (
    <PreferencesProvider>
      <Fixture />
    </PreferencesProvider>
  ));
  return prefs;
}

const stored = () => JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY)!);

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  Reflect.deleteProperty(window, "matchMedia");
});

describe("preferences store", () => {
  it("uses defaults when storage is empty", () => {
    const prefs = createPrefs();
    expect(prefs.state.vimNavigation).toBe(true);
    expect(prefs.state.escapeCancels).toBe(true);
    expect(prefs.state.relativeRows).toBe(false);
    expect(prefs.state.theme).toBe("system");
    expect(prefs.state.rowLimit).toBe(250);
    expect(prefs.state.primaryColor).toBeNull();
  });

  it("defaults to System rather than a stale document theme", () => {
    document.documentElement.dataset.theme = "light";
    const prefs = createPrefs();
    expect(prefs.state.theme).toBe("system");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("loads persisted preferences", () => {
    localStorage.setItem(
      PREFERENCES_STORAGE_KEY,
      JSON.stringify({
        vimNavigation: false,
        escapeCancels: false,
        relativeRows: true,
        theme: "light",
        rowLimit: 1000,
      }),
    );
    const prefs = createPrefs();
    expect(prefs.state.vimNavigation).toBe(false);
    expect(prefs.state.escapeCancels).toBe(false);
    expect(prefs.state.relativeRows).toBe(true);
    expect(prefs.state.theme).toBe("light");
    expect(prefs.state.rowLimit).toBe(1000);
    // The stored theme is applied to the document on load.
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("sanitizes invalid stored values field by field", () => {
    localStorage.setItem(
      PREFERENCES_STORAGE_KEY,
      JSON.stringify({
        vimNavigation: "yes",
        escapeCancels: false,
        relativeRows: 1,
        theme: "neon",
        rowLimit: 999,
      }),
    );
    const prefs = createPrefs();
    expect(prefs.state.vimNavigation).toBe(true);
    expect(prefs.state.escapeCancels).toBe(false); // valid value kept
    expect(prefs.state.relativeRows).toBe(false);
    expect(prefs.state.theme).toBe("system");
    expect(prefs.state.rowLimit).toBe(250); // not one of 250/500/1000
  });

  it("falls back to defaults on corrupt JSON", () => {
    localStorage.setItem(PREFERENCES_STORAGE_KEY, "{not json");
    const prefs = createPrefs();
    expect(prefs.state.vimNavigation).toBe(true);
    expect(prefs.state.theme).toBe("system");
    expect(prefs.state.rowLimit).toBe(250);
  });

  it("applies and persists a valid primary color, then resets it", () => {
    localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify({ primaryColor: "#3B82F6" }));
    const prefs = createPrefs();
    expect(prefs.state.primaryColor).toBe("#3b82f6");
    expect(document.documentElement.style.getPropertyValue("--primary")).toBe("#3b82f6");
    expect(stored().primaryColor).toBe("#3B82F6");
    prefs.reset();
    expect(prefs.state.primaryColor).toBeNull();
    expect(document.documentElement.style.getPropertyValue("--primary")).toBe("");
  });

  it("rejects an invalid primary color", () => {
    localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify({ primaryColor: "orange" }));
    expect(createPrefs().state.primaryColor).toBeNull();
  });

  it("update patches state, persists, and applies the theme", () => {
    const prefs = createPrefs();
    prefs.update({ relativeRows: true, rowLimit: 500, theme: "light" });
    expect(prefs.state.relativeRows).toBe(true);
    expect(prefs.state.rowLimit).toBe(500);
    expect(prefs.state.theme).toBe("light");
    expect(stored()).toMatchObject({ relativeRows: true, rowLimit: 500, theme: "light" });
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
  });

  it("System follows live OS changes and explicit themes stop following", () => {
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
    const prefs = createPrefs();
    expect(prefs.state.theme).toBe("system");
    expect(document.documentElement.dataset.theme).toBe("dark");
    light = true;
    listeners.forEach((listener) => listener());
    expect(document.documentElement.dataset.theme).toBe("light");
    prefs.update({ theme: "dark" });
    light = false;
    listeners.forEach((listener) => listener());
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(listeners.size).toBe(0);
    Reflect.deleteProperty(window, "matchMedia");
  });

  it("reset restores, persists, and applies defaults", () => {
    const prefs = createPrefs();
    prefs.update({ vimNavigation: false, theme: "light", rowLimit: 1000 });
    prefs.reset();
    expect(prefs.state.vimNavigation).toBe(true);
    expect(prefs.state.theme).toBe("system");
    expect(prefs.state.rowLimit).toBe(250);
    expect(stored()).toMatchObject({
      vimNavigation: true,
      escapeCancels: true,
      relativeRows: false,
      theme: "system",
      rowLimit: 250,
    });
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
