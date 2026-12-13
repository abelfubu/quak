import { invoke } from "@tauri-apps/api/core";
import { createSyncedAppearance, type AppearanceSettingsValue } from "@quak/ui";

export type GhGlobalSettings = AppearanceSettingsValue;

/** Suite appearance loaded from ~/.config/quak/global.yml. */
export function createGhAppearance() {
  return createSyncedAppearance({
    load: () => invoke<GhGlobalSettings>("load_appearance_settings"),
    save: (settings) => invoke<GhGlobalSettings>("save_appearance_settings", { settings }),
  });
}
