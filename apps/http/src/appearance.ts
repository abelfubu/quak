import { invoke } from "@tauri-apps/api/core";
import { createSyncedAppearance, DEFAULT_ACCENT_COLORS, withAppearanceDefaults, type AppearanceSettingsValue } from "@quak/theme";
import { isNative } from "./lib/workspace";

const STORAGE = "quak.http.appearance.v1";
const DEFAULT_APPEARANCE: AppearanceSettingsValue = {
  theme: "system",
  colorTheme: "github",
  primaryColor: null,
  primaryColorLight: DEFAULT_ACCENT_COLORS.light,
  primaryColorDark: DEFAULT_ACCENT_COLORS.dark,
};

export function parseGlobalAppearance(source: string): Partial<AppearanceSettingsValue> {
  const result: Partial<AppearanceSettingsValue> = {};
  for (const line of source.replaceAll("\r\n", "\n").split("\n")) {
    const match = line.match(/^\s*(appearance:\s*)?(theme|colorTheme|primaryColor|primaryColorLight|primaryColorDark):\s*(.*?)\s*$/);
    if (!match) continue;
    const value = match[3].replace(/^['"]|['"]$/g, "");
    if (match[2] === "theme" && (value === "system" || value === "light" || value === "dark")) result.theme = value;
    if (match[2] === "colorTheme" && value) result.colorTheme = value as AppearanceSettingsValue["colorTheme"];
    if (match[2] === "primaryColor") result.primaryColor = value && value !== "null" ? value : null;
    if (match[2] === "primaryColorLight") result.primaryColorLight = value && value !== "null" ? value : null;
    if (match[2] === "primaryColorDark") result.primaryColorDark = value && value !== "null" ? value : null;
  }
  return result;
}

export function createHttpAppearance() {
  return createSyncedAppearance({
    load: async () => {
      if (isNative()) {
        try { return withAppearanceDefaults(DEFAULT_APPEARANCE, await invoke<Partial<AppearanceSettingsValue>>("load_appearance_settings")); }
        catch { return DEFAULT_APPEARANCE; }
      }
      try { return withAppearanceDefaults(DEFAULT_APPEARANCE, JSON.parse(localStorage.getItem(STORAGE) ?? "null") ?? {}); }
      catch { return DEFAULT_APPEARANCE; }
    },
    save: async (next) => {
      localStorage.setItem(STORAGE, JSON.stringify(next));
      if (isNative()) await invoke("save_appearance_settings", { settings: next });
      return next;
    },
  });
}
